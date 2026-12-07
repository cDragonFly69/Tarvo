import type { ClaudeUsageDailyPoint } from '../../../../shared/agent-usage/analytics/claude-usage-types'
import type { UsageOverviewInput, UsageProviderId } from './usage-overview-types'
import { dailyTotals, type DailyTotals, type UsageAmounts } from './t3-code/usage-data'

export function getClaudeDailyTotal(entry: ClaudeUsageDailyPoint): number {
  return entry.inputTokens + entry.outputTokens + entry.cacheReadTokens + entry.cacheWriteTokens
}

export function buildDailyOverview(input: UsageOverviewInput): DailyTotals[] {
  const byDay = new Map<string, Map<UsageProviderId, UsageAmounts>>()
  const collect = (
    provider: UsageProviderId,
    day: string,
    tokens: number,
    cost?: number | null,
    hasUnpricedUsage?: boolean
  ) => {
    const providers = byDay.get(day) ?? new Map<UsageProviderId, UsageAmounts>()
    providers.set(provider, {
      totalTokens: tokens,
      costUsd: cost ?? (tokens === 0 ? 0 : null),
      partialCost: tokens > 0 && (cost == null || hasUnpricedUsage !== false)
    })
    byDay.set(day, providers)
  }
  for (const row of input.claude.daily) {
    collect('claude', row.day, getClaudeDailyTotal(row), row.estimatedCostUsd, row.hasUnpricedUsage)
  }
  for (const provider of ['codex', 'opencode', 'antigravity'] as const) {
    for (const row of input[provider]?.daily ?? []) {
      collect(provider, row.day, row.totalTokens, row.estimatedCostUsd, row.hasUnpricedUsage)
    }
  }
  for (const row of input.muse.daily) {
    collect('muse', row.day, row.totalTokens)
  }
  return [...byDay]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, providers]) => dailyTotals(date, providers))
}

function formatLocalDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getRecentUsageDays(
  daily: DailyTotals[],
  dayCount: number,
  anchorDate = new Date()
): DailyTotals[] {
  const byDay = new Map(daily.map((entry) => [entry.day, entry]))
  const count = Math.max(1, Math.floor(dayCount))
  const end = new Date(anchorDate)
  end.setHours(0, 0, 0, 0)

  const result: DailyTotals[] = []
  for (let offset = count - 1; offset >= 0; offset--) {
    const date = new Date(end)
    date.setDate(end.getDate() - offset)
    const day = formatLocalDay(date)
    result.push(byDay.get(day) ?? dailyTotals(day, new Map()))
  }
  return result
}
