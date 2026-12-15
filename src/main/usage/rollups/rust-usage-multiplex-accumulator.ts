import {
  RustMultiplexClient,
  RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS,
  getRustMultiplexClient
} from '../../rust-runtime/rust-multiplex-client'
import type { UsageEventAggregationResult } from './usage-event-aggregation'
import type { UsageAttributedEventFields } from './usage-rollup-records'
import { MAX_EVENT_BYTES, rawUsageBatchFrames, usageAttributionFrames } from './rust-usage-frames'
import { resolveHostLocale } from './rust-usage-host-locale'
import { RustUsageWriteBatcher } from './rust-usage-write-batcher'
import type {
  RustUsageAccumulator,
  RustUsageAggregationOptions,
  RustUsageProjection,
  RustUsageProvider
} from './rust-usage-aggregation'

export function createMultiplexRustUsageAccumulator<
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

  const writeBatcher = new RustUsageWriteBatcher(
    async (data) => {
      try {
        const sid = await ensureSession()
        await client.request('usage', 'write', { session: sid, data }, { signal: requests.signal })
      } catch (error) {
        recordFailure(error instanceof Error ? error : new Error(String(error)))
      }
    },
    () => failure
  )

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
    const bytes = Buffer.isBuffer(frame) ? frame : Buffer.from(frame, 'utf8')
    if (bytes.length > MAX_EVENT_BYTES) {
      throw recordFailure(new Error('Rust usage event exceeds 8 MiB.'))
    }
    await writeBatcher.enqueue(bytes)
  }

  async function requestBatch(frames: readonly (string | Buffer)[]): Promise<unknown> {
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
      await writeBatcher.flush()
      if (failure) {
        throw failure
      }
      const data = Buffer.concat(parts).toString('base64')
      if (!sessionId && !opening) {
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
      writeBatcher.discard()
      dedicatedClient?.dispose()
      donePromise = Promise.reject(failure)
      return donePromise
    }
    if (!opening && !sessionId && !writeBatcher.hasBufferedWrites) {
      dedicatedClient?.dispose()
      donePromise = Promise.resolve({ sessions: [], dailyAggregates: [] })
      return donePromise
    }
    donePromise = (async () => {
      try {
        const finalizeData = await writeBatcher.prepareFinalizeData()
        let sid = sessionId ?? (opening ? await opening : null)
        if (!sid) {
          sid = await ensureSession()
        }
        const params: { session: string; data?: string } = { session: sid }
        if (finalizeData !== undefined) {
          params.data = finalizeData
        }
        const result = await client.request<UsageEventAggregationResult<TMetric>>(
          'usage',
          'finalize',
          params,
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
    writeBatcher.discard()
    requests.abort(failure ?? new Error('Rust usage aggregation aborted.'))
    await writeBatcher.waitForQueue()
    const sid = sessionId
    sessionId = null
    if (sid) {
      try {
        await client.request(
          'usage',
          'close',
          { session: sid },
          { timeoutMs: RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS }
        )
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
      return requestBatch(rawUsageBatchFrames(provider, lines, context, partialTail))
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
