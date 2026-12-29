import { createRustUsageProcess } from './rust-usage-process'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { UsageEventAggregationResult } from './usage-event-aggregation'
import type { UsageAttributedEventFields } from './usage-rollup-records'
import type { UsageEventAttribution } from '../worktree-attribution/usage-event-attribution'
import {
  rawUsageBatchFrames,
  usageAttributionFrames,
  type RawUsageParseContext
} from './rust-usage-frames'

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

function resolveHostLocale(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale
    return locale && locale.trim().length > 0 ? locale.trim() : 'en-US'
  } catch {
    return 'en-US'
  }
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

/** Streams normalized events to `tavro-rust usage --input -` without buffering the corpus in JS. */
export function createRustUsageAccumulator<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(
  provider: RustUsageProvider,
  projection: RustUsageProjection = 'retained',
  options: RustUsageAggregationOptions = {}
): RustUsageAccumulator<TEvent, TMetric> {
  const process = createRustUsageProcess<UsageEventAggregationResult<TMetric>>({
    ...options,
    label: `tavro-rust usage (${provider}/${projection})`,
    args: () => [
      'usage',
      '--input',
      '-',
      '--provider',
      provider,
      '--projection',
      projection,
      '--now-ms',
      String(options.nowMs ?? Date.now()),
      '--locale',
      options.locale ?? resolveHostLocale(),
      ...(options.rawRecords ? ['--raw-records'] : []),
      ...(options.sqliteDatabase ? ['--opencode-database', options.sqliteDatabase] : [])
    ],
    emptyResult: () => ({ sessions: [], dailyAggregates: [] }),
    decode(raw) {
      const result: UsageEventAggregationResult<TMetric> | null = JSON.parse(raw)
      if (!result || !Array.isArray(result.sessions) || !Array.isArray(result.dailyAggregates)) {
        throw new Error('Invalid Rust usage aggregation response.')
      }
      return result
    }
  })
  return {
    add: (event) => process.write(`${JSON.stringify(event)}\n`),
    async parseRawBatch(lines, context, partialTail) {
      if (provider === 'opencode' || !options.rawRecords) {
        throw new Error('Rust raw usage parser is unavailable.')
      }
      return process.requestBatch(rawUsageBatchFrames(provider, lines, context, partialTail))
    },
    async nextDatabaseBatch() {
      if (provider !== 'opencode' || !options.sqliteDatabase) {
        throw new Error('Rust OpenCode database reader is unavailable.')
      }
      return process.requestBatch(['@next\n'])
    },
    async attributeRawRecords(attributions) {
      if (!options.rawRecords && !options.sqliteDatabase) {
        throw new Error('Rust usage attribution is unavailable.')
      }
      for (const frame of usageAttributionFrames(attributions)) {
        await process.write(frame)
      }
    },
    finalize: process.finalize,
    abort: process.abort
  }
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
