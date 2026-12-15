import type { UsageEventAggregationResult } from './usage-event-aggregation'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { UsageAttributedEventFields } from './usage-rollup-records'
import type { UsageEventAttribution } from '../worktree-attribution/usage-event-attribution'
import type { RawUsageParseContext } from './rust-usage-frames'
import { createLegacyRustUsageAccumulator } from './rust-usage-legacy-accumulator'
import { createMultiplexRustUsageAccumulator } from './rust-usage-multiplex-accumulator'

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
