import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { createRustUsageProcess } from '../../usage/rollups/rust-usage-process'

const SEGMENT_CHUNK_BYTES = 256 * 1024
const MAX_BATCH_EVENTS = 256

export type ClaudeRustHistoryEvent = {
  offset: number
  lineIndex: number
  fallbackId: string
  mayBeConversation: boolean
  message?: NativeChatMessage
  line?: string
}

type ClaudeBatchResponse =
  | {
      kind: 'claudeBatch'
      events: ClaudeRustHistoryEvent[]
      more: boolean
      consumedBytes?: number
    }
  | { kind: 'claudeError'; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function isNonNegSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function decodeEvent(value: unknown): ClaudeRustHistoryEvent {
  if (
    !isRecord(value) ||
    !isNonNegSafeInt(value.offset) ||
    !isNonNegSafeInt(value.lineIndex) ||
    typeof value.fallbackId !== 'string' ||
    typeof value.mayBeConversation !== 'boolean'
  ) {
    throw new Error('Invalid Rust Claude history event.')
  }
  return {
    offset: value.offset,
    lineIndex: value.lineIndex,
    fallbackId: value.fallbackId,
    mayBeConversation: value.mayBeConversation,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust claude-history emits canonical NativeChatMessage JSON.
    ...(value.message !== undefined ? { message: value.message as NativeChatMessage } : {}),
    ...(typeof value.line === 'string' ? { line: value.line } : {})
  }
}

function decodeBatchResponse(value: unknown): ClaudeBatchResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid Rust Claude history batch response.')
  }
  if (value.kind === 'claudeError' && typeof value.message === 'string') {
    return { kind: 'claudeError', message: value.message }
  }
  if (
    value.kind === 'claudeBatch' &&
    Array.isArray(value.events) &&
    value.events.length <= MAX_BATCH_EVENTS &&
    typeof value.more === 'boolean' &&
    (value.consumedBytes === undefined || isNonNegSafeInt(value.consumedBytes))
  ) {
    const events = value.events.map(decodeEvent)
    if (events.length === 0 && value.more) {
      throw new Error('Rust Claude history batch made no progress.')
    }
    return {
      kind: 'claudeBatch',
      events,
      more: value.more,
      ...(value.consumedBytes !== undefined ? { consumedBytes: value.consumedBytes } : {})
    }
  }
  throw new Error('Invalid Rust Claude history batch response.')
}

export async function streamClaudeTranscriptViaRust(
  config: { mode: 'import' | 'chat'; filePath: string; emitLine?: boolean },
  chunks: AsyncIterable<Buffer | string>,
  onEvent: (event: ClaudeRustHistoryEvent) => void,
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<number> {
  signal?.throwIfAborted()
  const runtime = createRustUsageProcess<number>({
    args: () => ['claude-history'],
    label: 'tavro-rust Claude history',
    spawnProcess,
    emptyResult: () => 0,
    decode(raw) {
      const parsed: unknown = JSON.parse(raw)
      if (
        !isRecord(parsed) ||
        parsed.kind !== 'claudeHistoryDone' ||
        !isNonNegSafeInt(parsed.totalBytes)
      ) {
        throw new Error('Rust Claude history did not complete.')
      }
      return parsed.totalBytes
    }
  })

  let stopping: Promise<void> | null = null
  const close = (): Promise<void> => {
    signal?.removeEventListener('abort', onAbort)
    stopping ??= runtime.abort()
    return stopping
  }
  const onAbort = (): void => {
    void close().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    await runtime.write(
      `@claude_start ${JSON.stringify({
        mode: config.mode,
        filePath: config.filePath,
        emitLine: config.emitLine ?? false
      })}\n`
    )

    const sendChunk = async (buffer: Buffer): Promise<void> => {
      if (buffer.length === 0) {
        return
      }
      signal?.throwIfAborted()
      let response = decodeBatchResponse(
        await runtime.requestBatch([`@claude_chunk ${buffer.length}\n`, buffer])
      )
      for (;;) {
        if (response.kind === 'claudeError') {
          throw new Error(response.message)
        }
        for (const event of response.events) {
          onEvent(event)
        }
        if (!response.more) {
          return
        }
        signal?.throwIfAborted()
        response = decodeBatchResponse(await runtime.requestBatch(['@claude_next\n']))
      }
    }

    let pending: Buffer[] = []
    let pendingBytes = 0
    for await (const rawChunk of chunks) {
      signal?.throwIfAborted()
      const chunk = typeof rawChunk === 'string' ? Buffer.from(rawChunk, 'utf8') : rawChunk
      if (pendingBytes > 0 && pendingBytes + chunk.length > SEGMENT_CHUNK_BYTES) {
        const merged = pending.length === 1 ? pending[0] : Buffer.concat(pending, pendingBytes)
        pending = []
        pendingBytes = 0
        await sendChunk(merged)
      }
      if (chunk.length >= SEGMENT_CHUNK_BYTES) {
        for (let start = 0; start < chunk.length; start += SEGMENT_CHUNK_BYTES) {
          await sendChunk(
            chunk.subarray(start, Math.min(chunk.length, start + SEGMENT_CHUNK_BYTES))
          )
        }
      } else if (chunk.length > 0) {
        pending.push(chunk)
        pendingBytes += chunk.length
      }
    }
    if (pendingBytes > 0) {
      const merged = pending.length === 1 ? pending[0] : Buffer.concat(pending, pendingBytes)
      pending = []
      pendingBytes = 0
      await sendChunk(merged)
    }

    signal?.throwIfAborted()
    let response = decodeBatchResponse(await runtime.requestBatch(['@claude_end\n']))
    let consumedBytes = 0
    for (;;) {
      if (response.kind === 'claudeError') {
        throw new Error(response.message)
      }
      if (response.consumedBytes !== undefined) {
        consumedBytes = response.consumedBytes
      }
      for (const event of response.events) {
        onEvent(event)
      }
      if (!response.more) {
        break
      }
      signal?.throwIfAborted()
      response = decodeBatchResponse(await runtime.requestBatch(['@claude_drain_done\n']))
    }
    await runtime.finalize()
    return consumedBytes
  } finally {
    await close()
  }
}
