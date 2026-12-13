import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { createRustUsageProcess } from '../../usage/rollups/rust-usage-process'

const SEGMENT_CHUNK_BYTES = 256 * 1024
const MAX_BATCH_EVENTS = 256

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

export function isNonNegSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

type BatchResponse<TEvent> =
  | {
      kind: 'batch'
      events: TEvent[]
      more: boolean
      consumedBytes?: number
    }
  | { kind: 'error'; message: string }

export type RustJsonlHistoryStreamSpec<TEvent> = {
  subcommand: string
  commandPrefix: string
  batchKind: string
  errorKind: string
  doneKind: string
  label: string
  startPayload: Record<string, unknown>
  decodeEvent: (value: unknown) => TEvent
}

export async function streamJsonlHistoryViaRust<TEvent>(
  spec: RustJsonlHistoryStreamSpec<TEvent>,
  chunks: AsyncIterable<Buffer | string>,
  onEvent: (event: TEvent) => void,
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<number> {
  signal?.throwIfAborted()

  const decodeBatchResponse = (value: unknown): BatchResponse<TEvent> => {
    if (!isRecord(value) || typeof value.kind !== 'string') {
      throw new Error(`Invalid ${spec.label} batch response.`)
    }
    if (value.kind === spec.errorKind && typeof value.message === 'string') {
      return { kind: 'error', message: value.message }
    }
    if (
      value.kind === spec.batchKind &&
      Array.isArray(value.events) &&
      value.events.length <= MAX_BATCH_EVENTS &&
      typeof value.more === 'boolean' &&
      (value.consumedBytes === undefined || isNonNegSafeInt(value.consumedBytes))
    ) {
      const events = value.events.map(spec.decodeEvent)
      if (events.length === 0 && value.more) {
        throw new Error(`${spec.label} batch made no progress.`)
      }
      return {
        kind: 'batch',
        events,
        more: value.more,
        ...(value.consumedBytes !== undefined ? { consumedBytes: value.consumedBytes } : {})
      }
    }
    throw new Error(`Invalid ${spec.label} batch response.`)
  }

  const runtime = createRustUsageProcess<number>({
    args: () => [spec.subcommand],
    label: spec.label,
    spawnProcess,
    emptyResult: () => 0,
    decode(raw) {
      const parsed: unknown = JSON.parse(raw)
      if (
        !isRecord(parsed) ||
        parsed.kind !== spec.doneKind ||
        !isNonNegSafeInt(parsed.totalBytes)
      ) {
        throw new Error(`${spec.label} did not complete.`)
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

  const prefix = spec.commandPrefix
  try {
    await runtime.write(`@${prefix}_start ${JSON.stringify(spec.startPayload)}\n`)

    const sendChunk = async (buffer: Buffer): Promise<void> => {
      if (buffer.length === 0) {
        return
      }
      signal?.throwIfAborted()
      let response = decodeBatchResponse(
        await runtime.requestBatch([`@${prefix}_chunk ${buffer.length}\n`, buffer])
      )
      for (;;) {
        if (response.kind === 'error') {
          throw new Error(response.message)
        }
        for (const event of response.events) {
          onEvent(event)
        }
        if (!response.more) {
          return
        }
        signal?.throwIfAborted()
        response = decodeBatchResponse(await runtime.requestBatch([`@${prefix}_next\n`]))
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
    let response = decodeBatchResponse(await runtime.requestBatch([`@${prefix}_end\n`]))
    let consumedBytes = 0
    for (;;) {
      if (response.kind === 'error') {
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
      response = decodeBatchResponse(await runtime.requestBatch([`@${prefix}_drain_done\n`]))
    }
    await runtime.finalize()
    return consumedBytes
  } finally {
    await close()
  }
}
