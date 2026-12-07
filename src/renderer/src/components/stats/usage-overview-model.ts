import { buildDailyOverview } from './usage-overview-daily-series'
import { dailyTotals, type DailyTotals } from './t3-code/usage-data'
import type {
  UsageOverviewInput,
  UsageOverviewModel,
  UsageProviderSelection,
  UsageProviderOverview
} from './usage-overview-types'
import {
  createAntigravityProvider,
  createClaudeProvider,
  createCodexProvider,
  createMuseProvider,
  createOpenCodeProvider
} from './usage-provider-normalization'
import type { Translate } from '@/i18n/use-translate'

export function buildUsageOverview(input: UsageOverviewInput, t?: Translate): UsageOverviewModel {
  const providers = [
    createClaudeProvider(input.claude, t),
    createCodexProvider(input.codex, t),
    createOpenCodeProvider(input.opencode, t),
    createMuseProvider(input.muse, t),
    createAntigravityProvider(input.antigravity, t)
  ]
  return summarizeProviders(providers, buildDailyOverview(input))
}

function summarizeProviders(
  providers: UsageProviderOverview[],
  daily: DailyTotals[]
): UsageOverviewModel {
  const totalTokens = providers.reduce((sum, provider) => sum + provider.totalTokens, 0)
  const newInputTokens = providers.reduce((sum, provider) => sum + provider.newInputTokens, 0)
  const outputTokens = providers.reduce((sum, provider) => sum + provider.outputTokens, 0)
  const cacheTokens = providers.reduce((sum, provider) => sum + provider.cacheTokens, 0)
  const cacheWriteTokens = providers.reduce((sum, provider) => sum + provider.cacheWriteTokens, 0)
  const sessions = providers.reduce((sum, provider) => sum + provider.sessions, 0)
  const knownCost = providers.reduce((sum, provider) => sum + (provider.estimatedCostUsd ?? 0), 0)
  const hasKnownCost = providers.some((provider) => provider.estimatedCostUsd !== null)
  const hasPartialCost =
    hasKnownCost &&
    (daily.some((day) => day.partialCost) ||
      providers.some(
        (provider) =>
          provider.hasPartialCost || (provider.hasData && provider.estimatedCostUsd === null)
      ))
  const lastUpdatedAt =
    providers.reduce<number | null>(
      (latest, provider) =>
        provider.lastScanCompletedAt && (!latest || provider.lastScanCompletedAt > latest)
          ? provider.lastScanCompletedAt
          : latest,
      null
    ) ?? null

  return {
    providers,
    enabledProviderCount: providers.filter((provider) => provider.enabled).length,
    dataProviderCount: providers.filter((provider) => provider.hasData).length,
    hasAnyEnabledProvider: providers.some((provider) => provider.enabled),
    hasAnyData: providers.some((provider) => provider.hasData),
    totalTokens,
    newInputTokens,
    outputTokens,
    cacheTokens,
    cacheWriteTokens,
    sessions,
    estimatedCostUsd: hasKnownCost ? knownCost : null,
    hasPartialCost,
    daily,
    lastUpdatedAt
  }
}

export function filterUsageOverview(
  overview: UsageOverviewModel,
  providerFilter: UsageProviderSelection
): UsageOverviewModel {
  if (providerFilter === 'all') {
    return overview
  }
  const includes = (provider: UsageProviderOverview['id']) =>
    typeof providerFilter === 'string' ? provider === providerFilter : providerFilter.has(provider)
  const providers = overview.providers.filter((provider) => includes(provider.id))
  const daily = overview.daily.flatMap((entry) => {
    const totals = new Map([...entry.byProvider].filter(([provider]) => includes(provider)))
    return totals.size > 0 ? [dailyTotals(entry.day, totals)] : []
  })
  return summarizeProviders(providers, daily)
}
