import { highestUsageKey } from '../usage/rollups/highest-usage-key'
import { addCost } from '../usage/rollups/estimated-usage-cost'
import type {
  OpenCodeUsageBreakdownKind,
  OpenCodeUsageBreakdownRow,
  OpenCodeUsageDailyPoint,
  OpenCodeUsageRange,
  OpenCodeUsageScope,
  OpenCodeUsageSessionRow,
  OpenCodeUsageSummary
} from '../../shared/agent-usage/analytics/opencode-usage-types'
import type { OpenCodeUsageDailyAggregate, OpenCodeUsageSession } from './types'

export function buildOpenCodeUsageSummary(
  scope: OpenCodeUsageScope,
  range: OpenCodeUsageRange,
  filteredDaily: OpenCodeUsageDailyAggregate[],
  filteredSessions: OpenCodeUsageSession[]
): OpenCodeUsageSummary {
  let inputTokens = 0
  let cachedInputTokens = 0
  let cacheWriteInputTokens = 0
  let outputTokens = 0
  let reasoningOutputTokens = 0
  let totalTokens = 0
  let events = 0
  let estimatedCostUsd: number | null = null
  const byModel = new Map<string, number>()
  const byProject = new Map<string, number>()

  for (const row of filteredDaily) {
    inputTokens += row.inputTokens
    cachedInputTokens += row.cachedInputTokens
    cacheWriteInputTokens += row.cacheWriteInputTokens ?? 0
    outputTokens += row.outputTokens
    reasoningOutputTokens += row.reasoningOutputTokens
    totalTokens += row.totalTokens
    events += row.eventCount
    estimatedCostUsd = addCost(estimatedCostUsd, row.estimatedCostUsd)
    byModel.set(
      row.model ?? 'Unknown model',
      (byModel.get(row.model ?? 'Unknown model') ?? 0) + row.totalTokens
    )
    byProject.set(row.projectLabel, (byProject.get(row.projectLabel) ?? 0) + row.totalTokens)
  }

  const topModel = highestUsageKey(byModel)
  const topProject = highestUsageKey(byProject)

  return {
    scope,
    range,
    sessions: filteredSessions.length,
    events,
    inputTokens,
    cachedInputTokens,
    cacheWriteInputTokens,
    outputTokens,
    reasoningOutputTokens,
    totalTokens,
    estimatedCostUsd,
    topModel,
    topProject,
    hasAnyOpenCodeData: filteredSessions.length > 0 || filteredDaily.length > 0
  }
}

export function buildOpenCodeUsageDailyPoints(
  filteredDaily: OpenCodeUsageDailyAggregate[]
): OpenCodeUsageDailyPoint[] {
  const byDay = new Map<string, OpenCodeUsageDailyPoint>()
  for (const row of filteredDaily) {
    const existing = byDay.get(row.day) ?? {
      day: row.day,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: null,
      hasUnpricedUsage: false
    }
    existing.inputTokens += row.inputTokens
    existing.cachedInputTokens += row.cachedInputTokens
    existing.cacheWriteInputTokens =
      (existing.cacheWriteInputTokens ?? 0) + (row.cacheWriteInputTokens ?? 0)
    existing.outputTokens += row.outputTokens
    existing.reasoningOutputTokens += row.reasoningOutputTokens
    existing.totalTokens += row.totalTokens
    existing.estimatedCostUsd = addCost(existing.estimatedCostUsd, row.estimatedCostUsd)
    if (row.hasUnpricedUsage || (row.totalTokens > 0 && row.estimatedCostUsd === null)) {
      existing.hasUnpricedUsage = true
    } else if (
      !existing.hasUnpricedUsage &&
      row.hasUnpricedUsage === undefined &&
      row.totalTokens > 0 &&
      row.eventCount > 1
    ) {
      // A legacy multi-event subtotal is readable before its next scan, but its coverage is unknown.
      delete existing.hasUnpricedUsage
    }
    byDay.set(row.day, existing)
  }
  return [...byDay.values()].sort((left, right) => left.day.localeCompare(right.day))
}

export function buildOpenCodeUsageBreakdownRows(
  kind: OpenCodeUsageBreakdownKind,
  filteredDaily: OpenCodeUsageDailyAggregate[],
  filteredSessions: OpenCodeUsageSession[]
): OpenCodeUsageBreakdownRow[] {
  const rows = new Map<string, OpenCodeUsageBreakdownRow>()

  for (const daily of filteredDaily) {
    const key = kind === 'model' ? (daily.model ?? 'unknown') : daily.projectKey
    const label = kind === 'model' ? (daily.model ?? 'Unknown model') : daily.projectLabel
    const existing = rows.get(key) ?? {
      key,
      label,
      sessions: 0,
      events: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: null
    }
    existing.events += daily.eventCount
    existing.inputTokens += daily.inputTokens
    existing.cachedInputTokens += daily.cachedInputTokens
    existing.cacheWriteInputTokens =
      (existing.cacheWriteInputTokens ?? 0) + (daily.cacheWriteInputTokens ?? 0)
    existing.outputTokens += daily.outputTokens
    existing.reasoningOutputTokens += daily.reasoningOutputTokens
    existing.totalTokens += daily.totalTokens
    existing.estimatedCostUsd = addCost(existing.estimatedCostUsd, daily.estimatedCostUsd)
    rows.set(key, existing)
  }

  if (kind === 'model') {
    for (const session of filteredSessions) {
      for (const entry of session.modelBreakdown) {
        const row = rows.get(entry.modelKey)
        if (row) {
          row.sessions++
        }
      }
    }
  } else {
    for (const session of filteredSessions) {
      for (const entry of session.locationBreakdown) {
        const row = rows.get(entry.locationKey)
        if (row) {
          row.sessions++
        }
      }
    }
  }

  return [...rows.values()].sort((left, right) => right.totalTokens - left.totalTokens)
}

export function buildOpenCodeUsageRecentSessions(
  filteredSessions: OpenCodeUsageSession[],
  limit = 10
): OpenCodeUsageSessionRow[] {
  return filteredSessions.slice(0, limit).map((session): OpenCodeUsageSessionRow => ({
    sessionId: session.sessionId,
    lastActiveAt: session.lastTimestamp,
    durationMinutes: Math.max(
      0,
      Math.round(
        (new Date(session.lastTimestamp).getTime() - new Date(session.firstTimestamp).getTime()) /
          60_000
      )
    ),
    projectLabel: session.primaryProjectLabel,
    model: session.primaryModel,
    events: session.eventCount,
    inputTokens: session.totalInputTokens,
    cachedInputTokens: session.totalCachedInputTokens,
    cacheWriteInputTokens: session.cacheWriteInputTokens ?? 0,
    outputTokens: session.totalOutputTokens,
    reasoningOutputTokens: session.totalReasoningOutputTokens,
    totalTokens: session.totalTokens
  }))
}
