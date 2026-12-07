import { useMemo } from 'react'
import { useUsageObservation } from '../../store/slices/usage/use-usage-observation'
import { useAppStore } from '../../store'
import { getRecentUsageDays } from './usage-overview-daily-series'
import { buildUsageOverview, filterUsageOverview } from './usage-overview-model'
import { usageFailureMessage } from './usage-failure-message'
import { getRangeDayCount, getRangeLabel } from './usage-overview-range'
import type {
  UsageDisplayMetric,
  UsageProviderSelection,
  UsageProviderId,
  UsageRange,
  UsageScope
} from './usage-overview-types'
import { useTranslate } from '@/i18n/use-translate'

import { mergeHourlyUsage } from './t3-code/usage-hourly-data'
import { useUsageModelRows } from './usage-model-rows'

export function useUsageOverviewData(
  providerFilter: UsageProviderSelection,
  metric: UsageDisplayMetric
) {
  const t = useTranslate()
  const claudeFailure = useAppStore((state) => state.claudeUsageFailure)
  const claudeScanState = useAppStore((state) => state.claudeUsageScanState)
  const claudeSummary = useAppStore((state) => state.claudeUsageSummary)
  const claudeDaily = useAppStore((state) => state.claudeUsageDaily)
  const claudeHourly = useAppStore((state) => state.claudeUsageHourly)
  const claudeWindow = useAppStore((state) => state.claudeUsageWindow)
  const claudeModelBreakdown = useAppStore((state) => state.claudeUsageModelBreakdown)
  const claudeScope = useAppStore((state) => state.claudeUsageScope)
  const claudeRange = useAppStore((state) => state.claudeUsageRange)
  const codexFailure = useAppStore((state) => state.codexUsageFailure)
  const codexScanState = useAppStore((state) => state.codexUsageScanState)
  const codexSummary = useAppStore((state) => state.codexUsageSummary)
  const codexDaily = useAppStore((state) => state.codexUsageDaily)
  const codexHourly = useAppStore((state) => state.codexUsageHourly)
  const codexWindow = useAppStore((state) => state.codexUsageWindow)
  const codexModelBreakdown = useAppStore((state) => state.codexUsageModelBreakdown)
  const codexScope = useAppStore((state) => state.codexUsageScope)
  const codexRange = useAppStore((state) => state.codexUsageRange)
  const openCodeFailure = useAppStore((state) => state.openCodeUsageFailure)
  const openCodeScanState = useAppStore((state) => state.openCodeUsageScanState)
  const openCodeSummary = useAppStore((state) => state.openCodeUsageSummary)
  const openCodeDaily = useAppStore((state) => state.openCodeUsageDaily)
  const openCodeHourly = useAppStore((state) => state.openCodeUsageHourly)
  const openCodeWindow = useAppStore((state) => state.openCodeUsageWindow)
  const hourlyUnavailable = useAppStore((state) => state.openCodeUsageHourlyUnavailable)
  const openCodeModelBreakdown = useAppStore((state) => state.openCodeUsageModelBreakdown)
  const openCodeScope = useAppStore((state) => state.openCodeUsageScope)
  const openCodeRange = useAppStore((state) => state.openCodeUsageRange)
  const museFailure = useAppStore((state) => state.museUsageFailure)
  const museScanState = useAppStore((state) => state.museUsageScanState)
  const museSummary = useAppStore((state) => state.museUsageSummary)
  const museDaily = useAppStore((state) => state.museUsageDaily)
  const museHourly = useAppStore((state) => state.museUsageHourly)
  const museWindow = useAppStore((state) => state.museUsageWindow)
  const museModelBreakdown = useAppStore((state) => state.museUsageModelBreakdown)
  const museScope = useAppStore((state) => state.museUsageScope)
  const museRange = useAppStore((state) => state.museUsageRange)
  const antigravityScanState = useAppStore((s) => s.antigravityUsageScanState)
  const antigravitySummary = useAppStore((s) => s.antigravityUsageSummary)
  const antigravityDaily = useAppStore((s) => s.antigravityUsageDaily)
  const antigravityHourly = useAppStore((s) => s.antigravityUsageHourly)
  const antigravityWindow = useAppStore((s) => s.antigravityUsageWindow)
  const antigravityModelBreakdown = useAppStore((s) => s.antigravityUsageModelBreakdown)
  const antigravityScope = useAppStore((s) => s.antigravityUsageScope)
  const antigravityRange = useAppStore((s) => s.antigravityUsageRange)
  const antigravityFailure = useAppStore((s) => s.antigravityUsageFailure)
  const observeAntigravityUsage = useAppStore((s) => s.observeAntigravityUsage)
  const refreshAntigravityUsage = useAppStore((s) => s.refreshAntigravityUsage)
  const enableAntigravityUsage = useAppStore((s) => s.enableAntigravityUsage)
  const setAntigravityUsageScope = useAppStore((s) => s.setAntigravityUsageScope)
  const setAntigravityUsageRange = useAppStore((s) => s.setAntigravityUsageRange)
  const observeClaudeUsage = useAppStore((state) => state.observeClaudeUsage)
  const observeCodexUsage = useAppStore((state) => state.observeCodexUsage)
  const observeOpenCodeUsage = useAppStore((state) => state.observeOpenCodeUsage)
  const observeMuseUsage = useAppStore((state) => state.observeMuseUsage)
  const refreshClaudeUsage = useAppStore((state) => state.refreshClaudeUsage)
  const refreshCodexUsage = useAppStore((state) => state.refreshCodexUsage)
  const refreshOpenCodeUsage = useAppStore((state) => state.refreshOpenCodeUsage)
  const refreshMuseUsage = useAppStore((state) => state.refreshMuseUsage)
  const enableClaudeUsage = useAppStore((state) => state.enableClaudeUsage)
  const enableCodexUsage = useAppStore((state) => state.enableCodexUsage)
  const enableOpenCodeUsage = useAppStore((state) => state.enableOpenCodeUsage)
  const enableMuseUsage = useAppStore((state) => state.enableMuseUsage)
  const setClaudeUsageScope = useAppStore((state) => state.setClaudeUsageScope)
  const setCodexUsageScope = useAppStore((state) => state.setCodexUsageScope)
  const setOpenCodeUsageScope = useAppStore((state) => state.setOpenCodeUsageScope)
  const setMuseUsageScope = useAppStore((state) => state.setMuseUsageScope)
  const setClaudeUsageRange = useAppStore((state) => state.setClaudeUsageRange)
  const setCodexUsageRange = useAppStore((state) => state.setCodexUsageRange)
  const setOpenCodeUsageRange = useAppStore((state) => state.setOpenCodeUsageRange)
  const setMuseUsageRange = useAppStore((state) => state.setMuseUsageRange)
  const recordFeatureInteraction = useAppStore((state) => state.recordFeatureInteraction)

  useUsageObservation(observeClaudeUsage)
  useUsageObservation(observeCodexUsage)
  useUsageObservation(observeOpenCodeUsage)
  useUsageObservation(observeMuseUsage)
  useUsageObservation(observeAntigravityUsage)

  const overview = useMemo(
    () =>
      buildUsageOverview({
        claude: { scanState: claudeScanState, summary: claudeSummary, daily: claudeDaily },
        codex: { scanState: codexScanState, summary: codexSummary, daily: codexDaily },
        opencode: { scanState: openCodeScanState, summary: openCodeSummary, daily: openCodeDaily },
        muse: { scanState: museScanState, summary: museSummary, daily: museDaily },
        antigravity: {
          scanState: antigravityScanState,
          summary: antigravitySummary,
          daily: antigravityDaily
        }
      }),
    [
      antigravityDaily,
      antigravityScanState,
      antigravitySummary,
      claudeDaily,
      claudeScanState,
      claudeSummary,
      codexDaily,
      codexScanState,
      codexSummary,
      museDaily,
      museScanState,
      museSummary,
      openCodeDaily,
      openCodeScanState,
      openCodeSummary
    ]
  )
  const selectedOverview = useMemo(
    () => filterUsageOverview(overview, providerFilter),
    [overview, providerFilter]
  )
  const modelRows = useUsageModelRows(
    {
      claude: claudeModelBreakdown,
      codex: codexModelBreakdown,
      opencode: openCodeModelBreakdown,
      muse: museModelBreakdown,
      antigravity: antigravityModelBreakdown
    },
    providerFilter,
    metric
  )

  const scopeByProvider: Record<UsageProviderId, UsageScope> = {
    claude: claudeScope,
    codex: codexScope,
    opencode: openCodeScope,
    muse: museScope,
    antigravity: antigravityScope
  }
  const rangeByProvider: Record<UsageProviderId, UsageRange> = {
    claude: claudeRange,
    codex: codexRange,
    opencode: openCodeRange,
    muse: museRange,
    antigravity: antigravityRange
  }
  const selectedProviders = selectedOverview.providers
  const hasOnlyUnreportedUsage =
    selectedProviders.some(
      (p) =>
        p.id === 'antigravity' && (p.missingUsageEvents ?? 0) > 0 && p.measuredUsageEvents === 0
    ) && selectedProviders.every((p) => p.id === 'antigravity' || !p.hasData)
  const uniqueScopes = new Set(overview.providers.map((provider) => scopeByProvider[provider.id]))
  const uniqueRanges = new Set(overview.providers.map((provider) => rangeByProvider[provider.id]))
  const hasMixedFilters = uniqueScopes.size > 1 || uniqueRanges.size > 1
  const selectedScope = uniqueScopes.size === 1 ? [...uniqueScopes][0] : undefined
  const selectedRange = uniqueRanges.size === 1 ? [...uniqueRanges][0] : undefined
  const rangeLabel = getRangeLabel(selectedRange, t)
  const trendDays = useMemo(
    () => getRecentUsageDays(selectedOverview.daily, getRangeDayCount(selectedRange ?? '30d')),
    [selectedOverview.daily, selectedRange]
  )
  const knownProviders = {
    claude: claudeScanState,
    codex: codexScanState,
    opencode: openCodeScanState,
    muse: museScanState,
    antigravity: antigravityScanState
  }
  const allProvidersKnown = Object.values(knownProviders).every(Boolean)
  const failures = [
    { id: 'claude', message: usageFailureMessage(claudeFailure, t) },
    { id: 'codex', message: usageFailureMessage(codexFailure, t) },
    { id: 'opencode', message: usageFailureMessage(openCodeFailure, t) },
    { id: 'muse', message: usageFailureMessage(museFailure, t) },
    { id: 'antigravity', message: usageFailureMessage(antigravityFailure, t) }
  ]
  const failureGroups = new Map<string, string[]>()
  for (const { id, message } of failures) {
    const provider = overview.providers.find((provider) => provider.id === id)
    const failure = message ?? provider?.lastScanError
    if (failure) {
      const label = provider?.label ?? id
      failureGroups.set(failure, [...(failureGroups.get(failure) ?? []), label])
    }
  }
  const canRefresh =
    overview.hasAnyEnabledProvider ||
    failureGroups.size > 0 ||
    Object.values(knownProviders).some((state) => !state)

  const refresh = (): void => {
    const untilTime = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString()
    void Promise.all([
      claudeScanState?.enabled || claudeFailure || !claudeScanState
        ? refreshClaudeUsage(untilTime)
        : Promise.resolve(),
      codexScanState?.enabled || codexFailure || !codexScanState
        ? refreshCodexUsage(untilTime)
        : Promise.resolve(),
      openCodeScanState?.enabled || openCodeFailure || !openCodeScanState
        ? refreshOpenCodeUsage(untilTime)
        : Promise.resolve(),
      antigravityScanState?.enabled || antigravityFailure || !antigravityScanState
        ? refreshAntigravityUsage(untilTime)
        : Promise.resolve(),
      museScanState?.enabled || museFailure || !museScanState
        ? refreshMuseUsage(untilTime)
        : Promise.resolve()
    ])
  }
  const setScopeForAll = (scope: UsageScope): void => {
    void Promise.all([
      setClaudeUsageScope(scope),
      setCodexUsageScope(scope),
      setOpenCodeUsageScope(scope),
      setMuseUsageScope(scope),
      setAntigravityUsageScope(scope)
    ])
  }
  const setRangeForAll = (range: UsageRange, untilTime?: string): void => {
    const until = untilTime ?? new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString()
    void Promise.all([
      setClaudeUsageRange(range, until),
      setCodexUsageRange(range, until),
      setOpenCodeUsageRange(range, until),
      setMuseUsageRange(range, until),
      setAntigravityUsageRange(range, until)
    ])
  }
  const enableProvider = (providerId: UsageProviderId): void => {
    recordFeatureInteraction('usage-tracking')
    if (providerId === 'claude') {
      void enableClaudeUsage()
    } else if (providerId === 'codex') {
      void enableCodexUsage()
    } else if (providerId === 'opencode') {
      void enableOpenCodeUsage()
    } else if (providerId === 'antigravity') {
      void enableAntigravityUsage()
    } else {
      void enableMuseUsage()
    }
  }

  const hourly = mergeHourlyUsage(
    {
      claude: claudeHourly,
      codex: codexHourly,
      opencode: openCodeHourly,
      muse: museHourly,
      antigravity: antigravityHourly
    },
    selectedProviders.map((p) => p.id)
  )
  const window = claudeWindow ?? codexWindow ?? openCodeWindow ?? museWindow ?? antigravityWindow
  return {
    hourly,
    window,
    chartWindow: {
      days: trendDays.map((day) => day.day),
      hours: hourly.map((hour) => hour.hourStart),
      resolution: selectedRange === '24h' ? ('hour' as const) : ('day' as const),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      hour12: false,
      referenceTime: window?.untilTime
    },
    hourlyUnavailable: selectedProviders.some((p) => p.id === 'opencode') && hourlyUnavailable,
    overview,
    selectedOverview,
    selectedProviders,
    hasOnlyUnreportedUsage,
    selectedScope,
    selectedRange,
    rangeLabel,
    trendDays,
    modelRows,
    knownProviders,
    allProvidersKnown,
    hasMixedFilters,
    failureGroups,
    canRefresh,
    isScanning: overview.providers.some((provider) => provider.isScanning),
    refresh,
    setScopeForAll,
    setRangeForAll,
    enableProvider
  }
}
