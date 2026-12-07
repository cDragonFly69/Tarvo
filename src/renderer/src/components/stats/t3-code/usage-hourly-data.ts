import type { ClaudeUsageSnapshot } from '../../../../../shared/agent-usage/analytics/claude-usage-types'
import type { CodexUsageSnapshot } from '../../../../../shared/agent-usage/analytics/codex-usage-types'
import type { OpenCodeUsageSnapshot } from '../../../../../shared/agent-usage/analytics/opencode-usage-types'
import type { MuseUsageSnapshot } from '../../../../../shared/agent-usage/analytics/muse-usage-types'
import type { UsageOverviewModelRow, UsageProviderId } from '../usage-overview-types'
import type { HourlyTotals, UsageProviderKind } from './usage-view-types'

type DailyPoint =
  | ClaudeUsageSnapshot['daily'][number]
  | CodexUsageSnapshot['daily'][number]
  | OpenCodeUsageSnapshot['daily'][number]
  | MuseUsageSnapshot['daily'][number]
type HourlyPoint =
  | NonNullable<ClaudeUsageSnapshot['hourly']>[number]
  | NonNullable<CodexUsageSnapshot['hourly']>[number]
  | NonNullable<OpenCodeUsageSnapshot['hourly']>[number]
  | NonNullable<MuseUsageSnapshot['hourly']>[number]

function chartAmounts(row: DailyPoint | HourlyPoint) {
  return {
    costKnown: 'estimatedCostUsd' in row && row.estimatedCostUsd !== null,
    totalTokens:
      'totalTokens' in row
        ? row.totalTokens
        : row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens,
    costUsd: 'estimatedCostUsd' in row ? (row.estimatedCostUsd ?? 0) : 0
  }
}

export function modelUsageHistory(
  provider: UsageProviderId,
  row: { daily?: readonly DailyPoint[]; hourly?: readonly HourlyPoint[] }
): Pick<UsageOverviewModelRow, 'daily' | 'hourly'> {
  return {
    daily: row.daily?.map((point) => {
      const amounts = chartAmounts(point)
      return { day: point.day, ...amounts, byProvider: new Map([[provider, amounts]]) }
    }),
    hourly: row.hourly?.map((point) => {
      const amounts = chartAmounts(point)
      return {
        hourStart: point.hour,
        day: point.hour.slice(0, 10),
        ...amounts,
        byProvider: new Map([[provider, amounts]])
      }
    })
  }
}

export function mergeHourlyUsage(
  input: {
    claude: ClaudeUsageSnapshot['hourly']
    codex: CodexUsageSnapshot['hourly']
    opencode: OpenCodeUsageSnapshot['hourly']
    antigravity?: CodexUsageSnapshot['hourly']
    muse: MuseUsageSnapshot['hourly']
  },
  selected: readonly UsageProviderId[]
): HourlyTotals[] {
  const byHour = new Map<string, Map<UsageProviderKind, ReturnType<typeof chartAmounts>>>()
  for (const provider of selected) {
    for (const row of input[provider] ?? []) {
      const values = byHour.get(row.hour) ?? new Map()
      values.set(provider, chartAmounts(row))
      byHour.set(row.hour, values)
    }
  }
  return [...byHour]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hourStart, byProvider]) => ({
      hourStart,
      day: hourStart.slice(0, 10),
      byProvider,
      costKnown: [...byProvider.values()].some((p) => p.costKnown),
      costUsd: [...byProvider.values()].reduce((sum, p) => sum + p.costUsd, 0),
      totalTokens: [...byProvider.values()].reduce((sum, p) => sum + p.totalTokens, 0)
    }))
}
