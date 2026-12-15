import {
  RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS,
  getRustMultiplexClient
} from '../rust-runtime/rust-multiplex-client'
import { MAX_EVENT_BYTES } from '../usage/rollups/rust-usage-frames'
import { decodeRustClaudeRollups } from './rust-claude-rollup-output'
import type { ClaudeUsageDailyAggregate, ClaudeUsagePersistedFile } from './types'

export type ClaudeRollups = Pick<ClaudeUsagePersistedFile, 'sessions' | 'dailyAggregates'>
export type ClaudeReportRollups = ClaudeRollups & { hourlyAggregates: ClaudeUsageDailyAggregate[] }
const BATCH_BYTES = 64 * 1024
const MAX_INPUT_BYTES = 256 * 1024 * 1024

export async function runClaudeRollups(
  frames: Iterable<object>,
  projection: 'retained' | 'sessions' | 'daily',
  merge = false
): Promise<ClaudeReportRollups> {
  const emptyResult = (): ClaudeReportRollups => ({
    sessions: [],
    dailyAggregates: [],
    hourlyAggregates: []
  })
  const client = getRustMultiplexClient()
  const requests = new AbortController()
  let sessionId: string | null = null
  let opening: Promise<string> | null = null
  let failure: Error | null = null
  let closed = false
  let finished = false
  let wroteAny = false

  function recordFailure(error: Error): Error {
    if (!failure) {
      failure = error
      requests.abort(error)
    }
    return failure
  }

  function ensureSession(): Promise<string> {
    if (failure) {
      return Promise.reject(failure)
    }
    if (sessionId) {
      return Promise.resolve(sessionId)
    }
    if (!opening) {
      opening = client
        .request<{ session?: unknown }>(
          'claude-rollups',
          'open',
          {
            projection,
            merge,
            locale: Intl.Collator().resolvedOptions().locale
          },
          { signal: requests.signal }
        )
        .then((response) => {
          if (typeof response?.session !== 'string') {
            throw new Error('Rust Claude rollups open returned no session.')
          }
          sessionId = response.session
          return response.session
        })
        .catch((error: unknown) => {
          throw recordFailure(error instanceof Error ? error : new Error(String(error)))
        })
    }
    return opening
  }

  async function writeChunk(chunk: string | Buffer): Promise<void> {
    if (closed) {
      throw new Error('Cannot add usage events after finalization or abort')
    }
    if (failure) {
      throw failure
    }
    try {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')
      if (bytes.length > MAX_EVENT_BYTES) {
        throw new Error('Rust usage event exceeds 8 MiB.')
      }
      wroteAny = true
      const sid = await ensureSession()
      await client.request(
        'claude-rollups',
        'write',
        { session: sid, data: bytes.toString('base64') },
        { signal: requests.signal }
      )
    } catch (error) {
      throw recordFailure(error instanceof Error ? error : new Error(String(error)))
    }
  }

  let batch: string[] = []
  let bytes = 0
  let total = 0
  try {
    for (const frame of frames) {
      const line = Buffer.isBuffer(frame) ? frame : `${JSON.stringify(frame)}\n`
      const size = Buffer.byteLength(line)
      total += size
      if (size > MAX_EVENT_BYTES || total > MAX_INPUT_BYTES) {
        throw new Error('Claude rollups exceed the 8 MiB frame or 256 MiB input limit.')
      }
      if (Buffer.isBuffer(line)) {
        await writeChunk(line)
        continue
      }
      if (bytes > 0 && bytes + size > BATCH_BYTES) {
        await writeChunk(batch.join(''))
        batch = []
        bytes = 0
      }
      batch.push(line)
      bytes += size
    }
    if (bytes) {
      await writeChunk(batch.join(''))
    }
    if (!wroteAny && !opening && !sessionId && !failure) {
      return emptyResult()
    }
    const sid = sessionId ?? (opening ? await opening : null)
    if (!sid) {
      throw new Error('Claude rollups process was not started.')
    }
    const response = await client.request<{ data?: unknown }>(
      'claude-rollups',
      'finalize',
      { session: sid },
      { signal: requests.signal }
    )
    if (typeof response?.data !== 'string') {
      throw new Error('Invalid Rust Claude rollups response.')
    }
    sessionId = null
    finished = true
    return decodeRustClaudeRollups(Buffer.from(response.data, 'base64'))
  } catch (error) {
    throw recordFailure(error instanceof Error ? error : new Error(String(error)))
  } finally {
    closed = true
    requests.abort(failure ?? new Error('Rust usage aggregation aborted.'))
    const sid = sessionId
    sessionId = null
    if (sid && !finished) {
      try {
        await client.request(
          'claude-rollups',
          'close',
          { session: sid },
          { timeoutMs: RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS }
        )
      } catch {
        /* session already dropped or binary unavailable */
      }
    }
  }
}
