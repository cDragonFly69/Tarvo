import {
  RustMultiplexClient,
  getRustMultiplexClient
} from '../../rust-runtime/rust-multiplex-client'
import type { UsageEventAggregationResult } from './usage-event-aggregation'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { UsageAttributedEventFields } from './usage-rollup-records'
import type { UsageEventAttribution } from '../worktree-attribution/usage-event-attribution'
import {
  MAX_EVENT_BYTES,
  rawUsageBatchFrames,
  usageAttributionFrames,
  type RawUsageParseContext
} from './rust-usage-frames'
import { createLegacyRustUsageAccumulator } from './rust-usage-legacy-accumulator'
import { resolveHostLocale } from './rust-usage-host-locale'

export type RustUsageProvider = 'codex' | 'opencode' | 'muse'
export type RustUsageProjection = 'retained' | 'sessions' | 'daily'

export type RustUsageAggregationOptions = {
  nowMs?: number
  locale?: string
  executable?: string
  spawnProcess?: PipedProcessSpawner
  rawRecords?: boolean
  sqliteDatabase?: string
}

export type RustUsageAccumulator<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
> = {
  add(event: TEvent): Promise<void>
  parseRawBatch(
    lines: readonly Buffer[],
    context: RawUsageParseContext,
    partialTail: boolean
  ): Promise<unknown>
  nextDatabaseBatch(): Promise<unknown>
  attributeRawRecords(
    attributions: readonly (UsageEventAttribution & { index: number })[]
  ): Promise<void>
  finalize(): Promise<UsageEventAggregationResult<TMetric>>
  abort(): Promise<void>
}

function createMultiplexRustUsageAccumulator<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(
  provider: RustUsageProvider,
  projection: RustUsageProjection,
  options: RustUsageAggregationOptions
): RustUsageAccumulator<TEvent, TMetric> {
  const dedicatedClient = options.executable
    ? new RustMultiplexClient({ executable: options.executable })
    : null
  const client = dedicatedClient ?? getRustMultiplexClient()
  const requests = new AbortController()
  let opening: Promise<string> | null = null
  let sessionId: string | null = null
  let failure: Error | null = null
  let closed = false
  let finished = false
  let pendingBatch = false
  let donePromise: Promise<UsageEventAggregationResult<TMetric>> | null = null

  function recordFailure(error: Error): Error {
    if (!failure) {
      failure = error
      requests.abort(error)
    }
    return failure
  }

  function openParams(): Record<string, unknown> {
    return {
      provider,
      projection,
      nowMs: options.nowMs ?? Date.now(),
      locale: options.locale ?? resolveHostLocale(),
      rawRecords: options.rawRecords === true
    }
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
        .request<{ session?: unknown }>('usage', 'open', openParams(), { signal: requests.signal })
        .then((response) => {
          if (typeof response?.session !== 'string') {
            throw new Error('Rust usage multiplex open returned no session.')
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

  async function writeFrame(frame: string | Buffer): Promise<void> {
    if (closed) {
      throw new Error('Cannot add usage events after finalization or abort')
    }
    if (failure) {
      throw failure
    }
    try {
      const bytes = Buffer.isBuffer(frame) ? frame : Buffer.from(frame, 'utf8')
      if (bytes.length > MAX_EVENT_BYTES) {
        throw new Error('Rust usage event exceeds 8 MiB.')
      }
      const sid = await ensureSession()
      // Old streaming writes returned after pipe drain; Rust processing errors surface at finalize.
      void client
        .request(
          'usage',
          'write',
          { session: sid, data: bytes.toString('base64') },
          { signal: requests.signal }
        )
        .catch((error: unknown) => {
          recordFailure(error instanceof Error ? error : new Error(String(error)))
        })
    } catch (error) {
      throw recordFailure(error instanceof Error ? error : new Error(String(error)))
    }
  }

  async function requestBatch(
    frames: readonly (string | Buffer)[],
    openWithBatch: boolean
  ): Promise<unknown> {
    if (pendingBatch || closed || failure) {
      throw failure ?? new Error('Rust usage process is unavailable or busy.')
    }
    pendingBatch = true
    try {
      const parts = frames.map((frame) =>
        Buffer.isBuffer(frame) ? frame : Buffer.from(frame, 'utf8')
      )
      for (const part of parts) {
        if (part.length > MAX_EVENT_BYTES) {
          throw new Error('Rust usage event exceeds 8 MiB.')
        }
      }
      const combined = Buffer.concat(parts)
      const data = combined.toString('base64')
      if (openWithBatch) {
        const response = await client.request<{ session?: unknown; batch?: unknown }>(
          'usage',
          'openBatch',
          { ...openParams(), data },
          { signal: requests.signal }
        )
        if (typeof response?.session !== 'string' || response.batch === undefined) {
          throw new Error('Rust usage multiplex openBatch returned an invalid response.')
        }
        sessionId = response.session
        return response.batch
      }
      const sid = await ensureSession()
      return await client.request(
        'usage',
        'batch',
        { session: sid, data },
        { signal: requests.signal }
      )
    } catch (error) {
      throw recordFailure(error instanceof Error ? error : new Error(String(error)))
    } finally {
      pendingBatch = false
    }
  }

  function finalize(): Promise<UsageEventAggregationResult<TMetric>> {
    if (donePromise) {
      return donePromise
    }
    if (pendingBatch) {
      recordFailure(new Error('Cannot finalize Rust usage while a raw batch is pending.'))
    }
    closed = true
    if (failure) {
      dedicatedClient?.dispose()
      donePromise = Promise.reject(failure)
      return donePromise
    }
    if (!opening && !sessionId) {
      dedicatedClient?.dispose()
      donePromise = Promise.resolve({ sessions: [], dailyAggregates: [] })
      return donePromise
    }
    donePromise = (async () => {
      try {
        const sid = sessionId ?? (opening ? await opening : null)
        if (!sid) {
          throw new Error('Rust usage process was not started.')
        }
        const result = await client.request<UsageEventAggregationResult<TMetric>>(
          'usage',
          'finalize',
          { session: sid },
          { signal: requests.signal }
        )
        if (!result || !Array.isArray(result.sessions) || !Array.isArray(result.dailyAggregates)) {
          throw new Error('Invalid Rust usage aggregation response.')
        }
        sessionId = null
        finished = true
        return result
      } catch (error) {
        throw recordFailure(error instanceof Error ? error : new Error(String(error)))
      } finally {
        dedicatedClient?.dispose()
      }
    })()
    return donePromise
  }

  async function abort(): Promise<void> {
    if (!finished) {
      recordFailure(new Error('Rust usage aggregation aborted.'))
    }
    closed = true
    requests.abort(failure ?? new Error('Rust usage aggregation aborted.'))
    const sid = sessionId
    sessionId = null
    if (sid) {
      try {
        await client.request('usage', 'close', { session: sid }, { timeoutMs: 0 })
      } catch {
        /* session already dropped or binary unavailable */
      }
    }
    if (opening) {
      try {
        await opening
      } catch {
        /* recorded */
      }
    }
    dedicatedClient?.dispose()
  }

  return {
    add: (event) => writeFrame(`${JSON.stringify(event)}\n`),
    async parseRawBatch(lines, context, partialTail) {
      if (provider === 'opencode' || !options.rawRecords) {
        throw new Error('Rust raw usage parser is unavailable.')
      }
      return requestBatch(
        rawUsageBatchFrames(provider, lines, context, partialTail),
        !sessionId && !opening
      )
    },
    async nextDatabaseBatch() {
      throw new Error('Rust OpenCode database reader is unavailable.')
    },
    async attributeRawRecords(attributions) {
      if (!options.rawRecords) {
        throw new Error('Rust usage attribution is unavailable.')
      }
      for (const frame of usageAttributionFrames(attributions)) {
        await writeFrame(frame)
      }
    },
    finalize,
    abort
  }
}

/** Streams normalized events through the shared resident multiplex channel without per-file spawns. */
export function createRustUsageAccumulator<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(
  provider: RustUsageProvider,
  projection: RustUsageProjection = 'retained',
  options: RustUsageAggregationOptions = {}
): RustUsageAccumulator<TEvent, TMetric> {
  if (options.spawnProcess || options.sqliteDatabase) {
    return createLegacyRustUsageAccumulator<TEvent, TMetric>(provider, projection, options)
  }
  return createMultiplexRustUsageAccumulator<TEvent, TMetric>(provider, projection, options)
}

export async function aggregateUsageEventsWithRust<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(
  provider: RustUsageProvider,
  events: Iterable<TEvent> | AsyncIterable<TEvent>,
  projection: RustUsageProjection = 'retained',
  options: RustUsageAggregationOptions = {}
): Promise<UsageEventAggregationResult<TMetric>> {
  const accumulator = createRustUsageAccumulator<TEvent, TMetric>(provider, projection, options)
  try {
    for await (const event of events) {
      await accumulator.add(event)
    }
    return await accumulator.finalize()
  } catch (error) {
    await accumulator.abort()
    throw error
  }
}
