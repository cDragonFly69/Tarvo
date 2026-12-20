import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { createRustUsageProcess } from '../../../usage/rollups/rust-usage-process'

const MAX_RECORD_BYTES = 16 * 1024 * 1024
const MAX_ID_BYTES = 64 * 1024
const HEADER_CHUNK_BYTES = 64 * 1024
const SEGMENT_CHUNK_BYTES = 256 * 1024
const MAX_BATCH_EVENTS = 256

export type CodexHistoryPosition = {
  thread_id: string
  end_ordinal_exclusive: number
  end_byte_offset: number
}

export type CodexHeaderResult = {
  headerDigest: string | null
  paginated: boolean
  base: CodexHistoryPosition | null
}

export type CodexSegmentConfig = {
  rolloutId: string
  paginated: boolean
  startOrdinal: number
  endOrdinalExclusive: number | null
  endByteOffset: number | null
  headerDigest: string | null
  selected: boolean
  mode: 'import' | 'fork'
}

export type CodexRustHistoryEvent = {
  line: string
  offset: number
  ordinal: number
  recordId: string
  emitRecord: boolean
  emitVisit: boolean
  visitIndex: number | null
}

type HeaderResponse =
  | { kind: 'codexHeaderNeedMore' }
  | { kind: 'codexHeader'; header: CodexHeaderResult }
  | { kind: 'codexError'; message: string }

type BatchResponse =
  | { kind: 'codexBatch'; events: CodexRustHistoryEvent[]; more: boolean; segmentBytes?: number }
  | { kind: 'codexError'; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function isNonNegSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function decodeHistoryPosition(value: unknown): CodexHistoryPosition | null {
  if (value === null || value === undefined) {
    return null
  }
  if (
    !isRecord(value) ||
    typeof value.thread_id !== 'string' ||
    !isNonNegSafeInt(value.end_ordinal_exclusive) ||
    !isNonNegSafeInt(value.end_byte_offset)
  ) {
    throw new Error('Invalid Rust Codex history position.')
  }
  return {
    thread_id: value.thread_id,
    end_ordinal_exclusive: value.end_ordinal_exclusive,
    end_byte_offset: value.end_byte_offset
  }
}

function decodeHeaderResponse(value: unknown): HeaderResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid Rust Codex history header response.')
  }
  if (value.kind === 'codexHeaderNeedMore') {
    return { kind: 'codexHeaderNeedMore' }
  }
  if (value.kind === 'codexError' && typeof value.message === 'string') {
    return { kind: 'codexError', message: value.message }
  }
  if (
    value.kind === 'codexHeader' &&
    (value.headerDigest === null || typeof value.headerDigest === 'string') &&
    typeof value.paginated === 'boolean'
  ) {
    return {
      kind: 'codexHeader',
      header: {
        headerDigest: value.headerDigest,
        paginated: value.paginated,
        base: decodeHistoryPosition(value.base)
      }
    }
  }
  throw new Error('Invalid Rust Codex history header response.')
}

function decodeEvent(value: unknown): CodexRustHistoryEvent {
  if (
    !isRecord(value) ||
    typeof value.line !== 'string' ||
    !isNonNegSafeInt(value.offset) ||
    !isNonNegSafeInt(value.ordinal) ||
    typeof value.recordId !== 'string' ||
    typeof value.emitRecord !== 'boolean' ||
    typeof value.emitVisit !== 'boolean' ||
    (value.visitIndex !== null && !isNonNegSafeInt(value.visitIndex)) ||
    Buffer.byteLength(value.line) > MAX_RECORD_BYTES ||
    Buffer.byteLength(value.recordId) > MAX_ID_BYTES
  ) {
    throw new Error('Invalid Rust Codex history event.')
  }
  return {
    line: value.line,
    offset: value.offset,
    ordinal: value.ordinal,
    recordId: value.recordId,
    emitRecord: value.emitRecord,
    emitVisit: value.emitVisit,
    visitIndex: value.visitIndex
  }
}

function decodeBatchResponse(value: unknown): BatchResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid Rust Codex history batch response.')
  }
  if (value.kind === 'codexError' && typeof value.message === 'string') {
    return { kind: 'codexError', message: value.message }
  }
  if (
    value.kind === 'codexBatch' &&
    Array.isArray(value.events) &&
    value.events.length <= MAX_BATCH_EVENTS &&
    typeof value.more === 'boolean' &&
    (value.segmentBytes === undefined || isNonNegSafeInt(value.segmentBytes))
  ) {
    const events = value.events.map(decodeEvent)
    if (events.length === 0 && value.more) {
      throw new Error('Rust Codex history batch made no progress.')
    }
    return {
      kind: 'codexBatch',
      events,
      more: value.more,
      ...(value.segmentBytes !== undefined ? { segmentBytes: value.segmentBytes } : {})
    }
  }
  throw new Error('Invalid Rust Codex history batch response.')
}

export function createRustCodexHistory(signal?: AbortSignal, spawnProcess?: PipedProcessSpawner) {
  const runtime = createRustUsageProcess<number>({
    args: () => ['codex-history'],
    label: 'tavro-rust Codex history',
    spawnProcess,
    emptyResult: () => 0,
    decode(raw) {
      const result: unknown = JSON.parse(raw)
      if (
        !isRecord(result) ||
        result.kind !== 'codexHistoryDone' ||
        !isNonNegSafeInt(result.totalBytes)
      ) {
        throw new Error('Rust Codex history did not complete.')
      }
      return result.totalBytes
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
      console.warn('[codex-local-history] Rust cleanup failed:', error)
    )
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  async function inspectHeader(
    chunks: AsyncIterable<Buffer>,
    hasEnd: boolean
  ): Promise<CodexHeaderResult> {
    signal?.throwIfAborted()
    if (stopping) {
      throw new Error('Codex history is closed.')
    }
    await runtime.write(`@header_start ${hasEnd ? 1 : 0}\n`)
    for await (const chunk of chunks) {
      for (let start = 0; start < chunk.length; start += HEADER_CHUNK_BYTES) {
        signal?.throwIfAborted()
        const slice = chunk.subarray(start, Math.min(chunk.length, start + HEADER_CHUNK_BYTES))
        const response = decodeHeaderResponse(
          await runtime.requestBatch([`@header_chunk ${slice.length}\n`, slice])
        )
        if (response.kind === 'codexError') {
          throw new Error(response.message)
        }
        if (response.kind === 'codexHeader') {
          return response.header
        }
      }
    }
    signal?.throwIfAborted()
    const response = decodeHeaderResponse(await runtime.requestBatch(['@header_eof\n']))
    if (response.kind === 'codexError') {
      throw new Error(response.message)
    }
    if (response.kind !== 'codexHeader') {
      throw new Error('Rust Codex history header did not complete.')
    }
    return response.header
  }

  async function streamSegment(
    config: CodexSegmentConfig,
    chunks: AsyncIterable<Buffer>,
    onEvent: (event: CodexRustHistoryEvent) => void
  ): Promise<number> {
    signal?.throwIfAborted()
    if (stopping) {
      throw new Error('Codex history is closed.')
    }
    await runtime.write(`@segment_start ${JSON.stringify(config)}\n`)

    const sendChunk = async (buffer: Buffer): Promise<void> => {
      if (buffer.length === 0) {
        return
      }
      signal?.throwIfAborted()
      let response = decodeBatchResponse(
        await runtime.requestBatch([`@segment_chunk ${buffer.length}\n`, buffer])
      )
      for (;;) {
        if (response.kind === 'codexError') {
          throw new Error(response.message)
        }
        for (const event of response.events) {
          onEvent(event)
        }
        if (!response.more) {
          return
        }
        signal?.throwIfAborted()
        response = decodeBatchResponse(await runtime.requestBatch(['@segment_next\n']))
      }
    }

    let pending: Buffer[] = []
    let pendingBytes = 0
    for await (const chunk of chunks) {
      signal?.throwIfAborted()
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
    let response = decodeBatchResponse(await runtime.requestBatch(['@segment_end\n']))
    let segmentBytes = 0
    for (;;) {
      if (response.kind === 'codexError') {
        throw new Error(response.message)
      }
      if (response.segmentBytes !== undefined) {
        segmentBytes = response.segmentBytes
      }
      for (const event of response.events) {
        onEvent(event)
      }
      if (!response.more) {
        return segmentBytes
      }
      signal?.throwIfAborted()
      response = decodeBatchResponse(await runtime.requestBatch(['@segment_drain_done\n']))
    }
  }

  return {
    inspectHeader,
    streamSegment,
    async finish(): Promise<number> {
      signal?.throwIfAborted()
      signal?.removeEventListener('abort', onAbort)
      return runtime.finalize()
    },
    close
  }
}
