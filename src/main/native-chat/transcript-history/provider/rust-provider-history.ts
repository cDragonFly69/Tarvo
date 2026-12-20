import { createReadStream } from 'node:fs'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { createRustUsageProcess } from '../../../usage/rollups/rust-usage-process'
import { transcriptFallbackId } from '../../transcript-streaming/transcript-fallback-id'

const MAX_RECORD_BYTES = 16 * 1024 * 1024
const MAX_ID_BYTES = 64 * 1024
const CHUNK_BYTES = 256 * 1024
const MAX_BATCH_EVENTS = 256

export type RustJsonlHistoryProvider = 'claude' | 'omp' | 'grok' | 'antigravity'

export type ProviderRustHistoryEvent = {
  line: string
  offset: number
  lineIndex: number
  recordId: string | null
  claudeUuid: string | null
  claudeSessionId: string | null
  forkTipRole: 'user' | 'assistant' | 'tool' | null
  forkTipTerminal: boolean
}

export type ProviderHistorySummary = {
  consumedBytes: number
  conversation: boolean
  observedSessionId: string | null
  observedCwd: string | null
}

type BatchResponse =
  | {
      kind: 'providerBatch'
      events: ProviderRustHistoryEvent[]
      more: boolean
      summary?: ProviderHistorySummary
    }
  | { kind: 'providerError'; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function isNonNegSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function optionalBoundedString(value: unknown, maxBytes: number): string | null {
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value !== 'string' || Buffer.byteLength(value) > maxBytes) {
    throw new Error('Invalid Rust provider history string field.')
  }
  return value
}

function decodeSummary(value: unknown): ProviderHistorySummary {
  if (
    !isRecord(value) ||
    !isNonNegSafeInt(value.consumedBytes) ||
    typeof value.conversation !== 'boolean'
  ) {
    throw new Error('Invalid Rust provider history summary.')
  }
  return {
    consumedBytes: value.consumedBytes,
    conversation: value.conversation,
    observedSessionId: optionalBoundedString(value.observedSessionId, MAX_ID_BYTES),
    observedCwd: optionalBoundedString(value.observedCwd, MAX_ID_BYTES)
  }
}

function decodeEvent(value: unknown): ProviderRustHistoryEvent {
  if (
    !isRecord(value) ||
    typeof value.line !== 'string' ||
    !isNonNegSafeInt(value.offset) ||
    !isNonNegSafeInt(value.lineIndex) ||
    Buffer.byteLength(value.line) > MAX_RECORD_BYTES
  ) {
    throw new Error('Invalid Rust provider history event.')
  }
  const forkTipRole =
    value.forkTipRole === undefined || value.forkTipRole === null
      ? null
      : value.forkTipRole === 'user' ||
          value.forkTipRole === 'assistant' ||
          value.forkTipRole === 'tool'
        ? value.forkTipRole
        : (() => {
            throw new Error('Invalid Rust provider history forkTipRole.')
          })()
  const forkTipTerminal =
    value.forkTipTerminal === undefined || value.forkTipTerminal === null
      ? false
      : typeof value.forkTipTerminal === 'boolean'
        ? value.forkTipTerminal
        : (() => {
            throw new Error('Invalid Rust provider history forkTipTerminal.')
          })()
  return {
    line: value.line,
    offset: value.offset,
    lineIndex: value.lineIndex,
    recordId: optionalBoundedString(value.recordId, MAX_ID_BYTES),
    claudeUuid: optionalBoundedString(value.claudeUuid, MAX_ID_BYTES),
    claudeSessionId: optionalBoundedString(value.claudeSessionId, MAX_ID_BYTES),
    forkTipRole,
    forkTipTerminal
  }
}

function decodeBatchResponse(value: unknown): BatchResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid Rust provider history batch response.')
  }
  if (value.kind === 'providerError' && typeof value.message === 'string') {
    return { kind: 'providerError', message: value.message }
  }
  if (
    value.kind === 'providerBatch' &&
    Array.isArray(value.events) &&
    value.events.length <= MAX_BATCH_EVENTS &&
    typeof value.more === 'boolean'
  ) {
    const events = value.events.map(decodeEvent)
    if (events.length === 0 && value.more) {
      throw new Error('Rust provider history batch made no progress.')
    }
    return {
      kind: 'providerBatch',
      events,
      more: value.more,
      ...(value.summary !== undefined ? { summary: decodeSummary(value.summary) } : {})
    }
  }
  throw new Error('Invalid Rust provider history batch response.')
}

export function createRustProviderHistory(
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
) {
  const runtime = createRustUsageProcess<ProviderHistorySummary>({
    args: () => ['provider-history'],
    label: 'tavro-rust provider history',
    spawnProcess,
    emptyResult: () => ({
      consumedBytes: 0,
      conversation: false,
      observedSessionId: null,
      observedCwd: null
    }),
    decode(raw) {
      const done: unknown = JSON.parse(raw)
      if (!isRecord(done) || done.kind !== 'providerDone') {
        throw new Error('Rust provider history did not finish cleanly.')
      }
      return decodeSummary(done)
    }
  })

  let stopping: Promise<void> | null = null
  const close = (): Promise<void> => {
    signal?.removeEventListener('abort', onAbort)
    stopping ??= runtime.abort()
    return stopping
  }
  const onAbort = (): void => {
    void close().catch((error: unknown) =>
      console.warn('[provider-history] Rust cleanup failed:', error)
    )
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  async function drainBatches(
    initial: BatchResponse,
    onEvent: (event: ProviderRustHistoryEvent) => void
  ): Promise<ProviderHistorySummary | undefined> {
    let batch = initial
    for (;;) {
      signal?.throwIfAborted()
      if (batch.kind === 'providerError') {
        throw new Error(batch.message)
      }
      for (const event of batch.events) {
        onEvent(event)
      }
      if (!batch.more) {
        return batch.summary
      }
      batch = decodeBatchResponse(await runtime.requestBatch(['@next\n']))
    }
  }

  async function stream(
    provider: RustJsonlHistoryProvider,
    bytes: AsyncIterable<Buffer | string>,
    onEvent: (event: ProviderRustHistoryEvent) => void,
    maxRecordBytes = MAX_RECORD_BYTES
  ): Promise<ProviderHistorySummary> {
    signal?.throwIfAborted()
    if (stopping) {
      throw new Error('Provider history is closed.')
    }
    await runtime.write(`@start ${JSON.stringify({ provider, maxRecordBytes })}\n`)
    for await (const chunk of bytes) {
      signal?.throwIfAborted()
      const raw = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')
      let offset = 0
      while (offset < raw.length) {
        signal?.throwIfAborted()
        const end = Math.min(offset + CHUNK_BYTES, raw.length)
        const slice = raw.subarray(offset, end)
        const first = decodeBatchResponse(
          await runtime.requestBatch([`@chunk ${slice.length}\n`, slice, '\n'])
        )
        await drainBatches(first, onEvent)
        offset = end
      }
    }
    signal?.throwIfAborted()
    const finalBatch = decodeBatchResponse(await runtime.requestBatch(['@eof\n']))
    const summary = await drainBatches(finalBatch, onEvent)
    if (!summary) {
      throw new Error('Rust provider history did not return summary.')
    }
    signal?.removeEventListener('abort', onAbort)
    return runtime.finalize()
  }

  return { stream, close }
}

export async function readProviderLocalHistory(input: {
  provider: RustJsonlHistoryProvider
  filePath: string
  signal?: AbortSignal
  maxRecordBytes?: number
  spawnProcess?: PipedProcessSpawner
  visit: (event: ProviderRustHistoryEvent, fallbackId: string) => void
}): Promise<ProviderHistorySummary> {
  input.signal?.throwIfAborted()
  const rust = createRustProviderHistory(input.signal, input.spawnProcess)
  const fileStream = createReadStream(input.filePath, { highWaterMark: CHUNK_BYTES })
  const onAbort = () => fileStream.destroy()
  input.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    return await rust.stream(
      input.provider,
      fileStream,
      (event) => input.visit(event, transcriptFallbackId(input.filePath, event.offset)),
      input.maxRecordBytes
    )
  } finally {
    input.signal?.removeEventListener('abort', onAbort)
    fileStream.destroy()
    await rust.close()
  }
}
