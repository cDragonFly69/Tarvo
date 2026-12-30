import { addCost } from '../usage/rollups/estimated-usage-cost'
import {
  getLocalUsageDay,
  getUsageRangeCutoff
} from '../usage/reporting/range-query/usage-calendar-range'
import { createUsageTimeWindow } from '../usage/reporting/range-query/usage-event-window'
import {
  sumUsageCostDetails,
  type UsageCostDetails
} from '../../shared/agent-usage/analytics/usage-cost-details'
import type {
  CodexUsageRange,
  CodexUsageScope
} from '../../shared/agent-usage/analytics/codex-usage-types'
import type {
  AntigravityUsageBreakdownRow,
  AntigravityUsageDailyPoint,
  AntigravityUsageSnapshot
} from '../../shared/agent-usage/analytics/antigravity-usage-types'
import type { UsageLogEntry } from '../../shared/agent-usage/analytics/usage-log-types'

export type EnrichedAntigravityEvent = UsageLogEntry & {
  reasoningTokens: number
  costDetails?: UsageCostDetails
}

function usageTotals(events: readonly EnrichedAntigravityEvent[]) {
  return events.reduce(
    (sum, event) => ({
      inputTokens:
        sum.inputTokens +
        (event.inputTokens ?? 0) +
        (event.cachedInputTokens ?? 0) +
        (event.cacheWriteTokens ?? 0),
      cachedInputTokens:
        sum.cachedInputTokens + (event.cachedInputTokens ?? 0) + (event.cacheWriteTokens ?? 0),
      cacheWriteInputTokens: sum.cacheWriteInputTokens + (event.cacheWriteTokens ?? 0),
      outputTokens: sum.outputTokens + (event.outputTokens ?? 0),
      reasoningOutputTokens: sum.reasoningOutputTokens + event.reasoningTokens,
      totalTokens: sum.totalTokens + (event.totalTokens ?? 0)
    }),
    {
      inputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens: 0
    }
  )
}

function addTotals<T extends ReturnType<typeof usageTotals>>(
  a: T,
  b: ReturnType<typeof usageTotals>
): T {
  return {
    ...a,
    inputTokens: a.inputTokens + b.inputTokens,
    cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
    cacheWriteInputTokens: a.cacheWriteInputTokens + b.cacheWriteInputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    reasoningOutputTokens: a.reasoningOutputTokens + b.reasoningOutputTokens,
    totalTokens: a.totalTokens + b.totalTokens
  }
}

export function buildAntigravityUsageSnapshot(input: {
  enabled: boolean
  entries: readonly EnrichedAntigravityEvent[]
  scanState: AntigravityUsageSnapshot['scanState']
  scope: CodexUsageScope
  range: CodexUsageRange
  untilTime?: string
}): AntigravityUsageSnapshot {
  const { enabled, entries, scanState, scope, range, untilTime } = input
  const window = range === '24h' ? createUsageTimeWindow(untilTime) : undefined
  const cutoff = window ? null : getUsageRangeCutoff(range)
  const events = enabled
    ? entries.filter((event) =>
        window
          ? event.timestamp >= window.sinceTime && event.timestamp < window.untilTime
          : !cutoff || (getLocalUsageDay(event.timestamp) ?? '') >= cutoff
      )
    : []
  const daily = new Map<string, AntigravityUsageDailyPoint>()
  const models = new Map<string, { row: AntigravityUsageBreakdownRow; sessions: Set<string> }>()
  const measured = events.filter((event) => event.totalTokens !== null)
  let totalCostUsd: number | null = null
  let hasUnpricedModels = false
  const allCostDetails: (UsageCostDetails | undefined)[] = []

  for (const event of measured) {
    const day = getLocalUsageDay(event.timestamp)!
    const totals = usageTotals([event])
    const prevDay = daily.get(day) ?? { day, ...usageTotals([]), estimatedCostUsd: null }
    daily.set(day, {
      ...addTotals(prevDay, totals),
      estimatedCostUsd: addCost(prevDay.estimatedCostUsd, event.costUsd)
    })
    totalCostUsd = addCost(totalCostUsd, event.costUsd)
    if (event.costUsd === null) {
      hasUnpricedModels = true
    }
    if (event.costDetails) {
      allCostDetails.push(event.costDetails)
    }
    const key = event.model ?? 'unreported'
    const model = models.get(key) ?? {
      sessions: new Set<string>(),
      row: {
        key,
        label: event.model ?? 'Model not reported',
        sessions: 0,
        events: 0,
        ...usageTotals([]),
        estimatedCostUsd: null,
        hasInferredPricing: false
      }
    }
    model.sessions.add(event.sessionId)
    model.row = {
      ...addTotals(model.row, totals),
      sessions: model.sessions.size,
      events: model.row.events + 1,
      estimatedCostUsd: addCost(model.row.estimatedCostUsd, event.costUsd),
      costDetails: sumUsageCostDetails([model.row.costDetails, event.costDetails])
    }
    models.set(key, model)
  }

  const modelBreakdown = [...models.values()]
    .map((model) => model.row)
    .sort((a, b) => b.totalTokens - a.totalTokens)
  const topModel = modelBreakdown[0]?.label ?? null
  const hourly = window
    ? Array.from({ length: 24 }, (_, index) => {
        const start = Date.parse(window.sinceTime) + index * 3_600_000
        const bucketEvents = measured.filter(
          (event) =>
            Date.parse(event.timestamp) >= start && Date.parse(event.timestamp) < start + 3_600_000
        )
        const bucketCost = bucketEvents.reduce<number | null>(
          (sum, event) => addCost(sum, event.costUsd),
          null
        )
        return {
          hour: new Date(start).toISOString(),
          ...usageTotals(bucketEvents),
          estimatedCostUsd: bucketCost
        }
      })
    : undefined
  const summaryCostDetails = sumUsageCostDetails(allCostDetails)
  return {
    window,
    hourly,
    scanState,
    summary: {
      scope,
      range,
      ...usageTotals(events),
      sessions: new Set(events.map((event) => event.sessionId)).size,
      events: events.length,
      missingUsageEvents: events.filter((event) => event.totalTokens === null).length,
      measuredUsageEvents: measured.length,
      estimatedCostUsd: totalCostUsd,
      ...(summaryCostDetails ? { costDetails: summaryCostDetails } : {}),
      hasUnpricedModels: hasUnpricedModels || (events.length > 0 && measured.length === 0),
      topModel,
      topProject: null,
      hasAnyAntigravityData: events.length > 0
    },
    daily: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day)),
    modelBreakdown,
    projectBreakdown: [],
    recentSessions: []
  }
}
