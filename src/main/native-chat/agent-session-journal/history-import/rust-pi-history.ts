import { createRustUsageProcess } from '../../../usage/rollups/rust-usage-process'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'

const MAX_RECORD_BYTES = 16 * 1024 * 1024
const MAX_ID_BYTES = 64 * 1024
const MAX_QUEUED_BYTES = 2 * MAX_RECORD_BYTES
const WRITE_CHUNK_BYTES = 64 * 1024
const MAX_PAGE_ROWS = 256

type PiHistoryEntry = { line: string; fallbackId: string; lineIndex: number }
type PiHistoryPage = { entries: PiHistoryEntry[]; done: boolean }

function decodePage(value: unknown): PiHistoryPage {
  if (
    !value ||
    typeof value !== 'object' ||
    !('kind' in value) ||
    value.kind !== 'piHistoryPage' ||
    !('done' in value) ||
    typeof value.done !== 'boolean' ||
    !('entries' in value) ||
    !Array.isArray(value.entries) ||
    value.entries.length > MAX_PAGE_ROWS
  ) {
    throw new Error('Invalid Rust Pi history page.')
  }
  const entries = value.entries.map((entry: unknown): PiHistoryEntry => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      !('line' in entry) ||
      typeof entry.line !== 'string' ||
      !('fallbackId' in entry) ||
      typeof entry.fallbackId !== 'string' ||
      !('lineIndex' in entry) ||
      typeof entry.lineIndex !== 'number' ||
      !Number.isSafeInteger(entry.lineIndex) ||
      entry.lineIndex < 0 ||
      Buffer.byteLength(entry.line) > MAX_RECORD_BYTES ||
      Buffer.byteLength(entry.fallbackId) > MAX_ID_BYTES
    ) {
      throw new Error('Invalid Rust Pi history entry.')
    }
    return { line: entry.line, fallbackId: entry.fallbackId, lineIndex: entry.lineIndex }
  })
  if (entries.length === 0 && !value.done) {
    throw new Error('Rust Pi history page made no progress.')
  }
  return { entries, done: value.done }
}

export function createRustPiHistory(signal?: AbortSignal, spawnProcess?: PipedProcessSpawner) {
  const runtime = createRustUsageProcess({
    args: () => ['pi-history'],
    label: 'tavro-rust Pi history',
    spawnProcess,
    emptyResult: () => {
      throw new Error('Pi history process was not started.')
    },
    decode(raw) {
      const result: unknown = JSON.parse(raw)
      if (
        !result ||
        typeof result !== 'object' ||
        !('kind' in result) ||
        result.kind !== 'piHistoryDone'
      ) {
        throw new Error('Rust Pi history did not complete.')
      }
    }
  })
  let frames: Buffer[] = []
  let queuedBytes = 0
  let stopping: Promise<void> | null = null
  const close = (): Promise<void> => {
    signal?.removeEventListener('abort', onAbort)
    frames = []
    queuedBytes = 0
    stopping ??= runtime.abort()
    return stopping
  }
  const onAbort = (): void => {
    void close().catch((error: unknown) =>
      console.warn('[journal-pi-import] Rust cleanup failed:', error)
    )
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  async function drain(): Promise<void> {
    signal?.throwIfAborted()
    const bytes = Buffer.concat(frames, queuedBytes)
    frames = []
    queuedBytes = 0
    for (let start = 0; start < bytes.length; start += WRITE_CHUNK_BYTES) {
      await runtime.write(bytes.subarray(start, start + WRITE_CHUNK_BYTES))
    }
  }

  return {
    record(line: string, fallbackId: string, lineIndex: number): void {
      signal?.throwIfAborted()
      if (stopping) {
        throw new Error('Pi history is closed.')
      }
      const body = Buffer.from(line)
      const id = Buffer.from(fallbackId)
      if (
        !Number.isSafeInteger(lineIndex) ||
        lineIndex < 0 ||
        body.length > MAX_RECORD_BYTES ||
        id.length > MAX_ID_BYTES
      ) {
        throw new Error('Pi history record exceeds its size or identity bounds.')
      }
      const header = Buffer.from(`@record ${lineIndex} ${id.length} ${body.length}\n`)
      const nextBytes = queuedBytes + header.length + id.length + body.length
      if (nextBytes > MAX_QUEUED_BYTES) {
        throw new Error('Pi history input must drain before queuing more records.')
      }
      queuedBytes = nextBytes
      frames.push(header, id, body)
    },
    drain,
    async project(visit: (entry: PiHistoryEntry) => void): Promise<void> {
      await drain()
      let command = '@project\n'
      for (;;) {
        signal?.throwIfAborted()
        const page = decodePage(await runtime.requestBatch([command]))
        for (const entry of page.entries) {
          visit(entry)
        }
        if (page.done) {
          break
        }
        command = '@next\n'
      }
      await runtime.finalize()
    },
    close
  }
}
