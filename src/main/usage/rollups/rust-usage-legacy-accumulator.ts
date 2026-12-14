import { createRustUsageProcess } from './rust-usage-process'
import type { UsageEventAggregationResult } from './usage-event-aggregation'
import type { UsageAttributedEventFields } from './usage-rollup-records'
import { rawUsageBatchFrames, usageAttributionFrames } from './rust-usage-frames'
import type {
  RustUsageAccumulator,
  RustUsageAggregationOptions,
  RustUsageProjection,
  RustUsageProvider
} from './rust-usage-aggregation'
import { resolveHostLocale } from './rust-usage-host-locale'

/** Legacy streaming process path kept for sqlite and injected spawn test seams. */
export function createLegacyRustUsageAccumulator<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(
  provider: RustUsageProvider,
  projection: RustUsageProjection,
  options: RustUsageAggregationOptions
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
