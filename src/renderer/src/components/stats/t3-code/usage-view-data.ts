import type { UsageOverviewModel, UsageOverviewModelRow } from '../usage-overview-types'
import type { DailyTotals as HostDailyTotals } from './usage-data'
import type {
  MergedUsage,
  DailyTotals,
  HourlyTotals,
  CategoryCost,
  SpeedCost
} from './usage-view-types'

export function chartDailyTotals(days: readonly HostDailyTotals[]): DailyTotals[] {
  return days.map((day) => ({
    day: day.day,
    costKnown: day.costUsd !== null,
    costUsd: day.costUsd ?? 0,
    totalTokens: day.totalTokens,
    byProvider: new Map(
      [...day.byProvider].map(([provider, amount]) => [
        provider,
        {
          costKnown: amount.costUsd !== null,
          costUsd: amount.costUsd ?? 0,
          totalTokens: amount.totalTokens
        }
      ])
    )
  }))
}

// The host owns scanning and pricing; this boundary only projects its results into T3's view contract.
export function usageViewData(
  overview: UsageOverviewModel,
  models: readonly UsageOverviewModelRow[],
  days: readonly HostDailyTotals[],
  hourly: readonly HourlyTotals[] = [],
  speedCost?: SpeedCost
): MergedUsage {
  const costUsd = overview.estimatedCostUsd ?? 0
  const categoryCost = {
    input: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    unsplit: 0
  } satisfies CategoryCost
  let cacheSavingsUsd: number | null = null
  for (const provider of overview.providers) {
    const detail = provider.costDetails
    if (!detail) {
      continue
    }
    for (const key of ['input', 'cacheRead', 'cacheWrite', 'output'] as const) {
      categoryCost[key] += detail.categoryCostUsd[key]
    }
    cacheSavingsUsd = (cacheSavingsUsd ?? 0) + detail.cacheSavingsUsd
  }
  categoryCost.unsplit = Math.max(
    0,
    costUsd -
      categoryCost.input -
      categoryCost.cacheRead -
      categoryCost.cacheWrite -
      categoryCost.output
  )
  const records = models.reduce((n, row) => n + row.records, 0)
  const unpricedRecords = models.reduce(
    (n, row) => n + (row.estimatedCostUsd === null ? row.records : 0),
    0
  )
  const reportedRecords = models.reduce(
    (n, row) =>
      n + (row.providerId === 'opencode' && row.estimatedCostUsd !== null ? row.records : 0),
    0
  )
  return {
    costKnown: overview.estimatedCostUsd !== null,
    costUsd,
    totalTokens: overview.totalTokens,
    sessions: overview.sessions,
    uncachedInputTokens: overview.newInputTokens,
    cachedInputTokens: overview.cacheTokens - overview.cacheWriteTokens,
    cacheCreationTokens: overview.cacheWriteTokens,
    outputTokens: overview.outputTokens,
    providers: overview.providers.map((p) => ({
      costKnown: p.estimatedCostUsd !== null,
      tokensKnown: !((p.missingUsageEvents ?? 0) > 0 && p.measuredUsageEvents === 0),
      provider: p.id,
      costUsd: p.estimatedCostUsd ?? 0,
      totalTokens: p.totalTokens,
      records: p.activityCount,
      sessions: p.sessions,
      costShare: costUsd > 0 ? (p.estimatedCostUsd ?? 0) / costUsd : 0,
      tokenShare: overview.totalTokens > 0 ? p.totalTokens / overview.totalTokens : 0
    })),
    models: models
      .map((row) => ({
        model: row.label,
        provider: row.providerId,
        costUsd: row.estimatedCostUsd ?? 0,
        totalTokens: row.tokens,
        tokens: { ...row.tokenBreakdown, reasoningTokens: 0 },
        records: row.records,
        unpricedRecords: row.estimatedCostUsd === null ? row.records : 0,
        unpricedTokens: row.estimatedCostUsd === null ? row.tokens : 0,
        costShare: costUsd > 0 ? (row.estimatedCostUsd ?? 0) / costUsd : 0,
        tokenShare: overview.totalTokens > 0 ? row.tokens / overview.totalTokens : 0
      }))
      .toSorted((a, b) => b.costUsd - a.costUsd),
    daily: chartDailyTotals(days),
    hourly,
    categoryCost,
    costQuality: {
      providerReportedShare: records > 0 ? reportedRecords / records : 0,
      modelPricedShare: records > 0 ? (records - unpricedRecords - reportedRecords) / records : 0,
      unpricedShare: records > 0 ? unpricedRecords / records : 0,
      cacheSavingsUsd
    },
    speedCost: speedCost ?? { standard: 0, fast: 0, ultrafast: 0, premium: 0 }
  }
}
