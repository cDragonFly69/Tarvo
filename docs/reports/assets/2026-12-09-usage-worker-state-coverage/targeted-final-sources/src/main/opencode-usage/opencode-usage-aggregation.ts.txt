import { createUsageEventAggregation } from '../usage/rollups/usage-event-aggregation'
import { addCost } from '../usage/rollups/estimated-usage-cost'
import type { OpenCodeUsageAttributedEvent } from './types'

export type OpenCodeUsageMetric = {
  estimatedCostUsd: number | null
  hasUnpricedUsage?: boolean
  cacheWriteInputTokens?: number
}

export const openCodeUsageAggregation = createUsageEventAggregation<
  Omit<OpenCodeUsageAttributedEvent, 'cwd'>,
  OpenCodeUsageMetric
>({
  metric: {
    empty: () => ({ estimatedCostUsd: null, hasUnpricedUsage: false, cacheWriteInputTokens: 0 }),
    fromEvent: (event) => ({
      estimatedCostUsd: event.estimatedCostUsd,
      hasUnpricedUsage: event.estimatedCostUsd === null && event.totalTokens > 0,
      cacheWriteInputTokens: event.cacheWriteInputTokens ?? 0
    }),
    fold: (target, source) => {
      target.estimatedCostUsd = addCost(target.estimatedCostUsd, source.estimatedCostUsd)
      target.hasUnpricedUsage ||= source.hasUnpricedUsage ?? false
      target.cacheWriteInputTokens =
        (target.cacheWriteInputTokens ?? 0) + (source.cacheWriteInputTokens ?? 0)
    }
  },
  cloneSessionForMerge: (session) => structuredClone(session)
})
