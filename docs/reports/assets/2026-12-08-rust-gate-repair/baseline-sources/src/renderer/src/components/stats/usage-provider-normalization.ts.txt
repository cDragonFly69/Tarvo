import { inputTokenBreakdown } from './t3-code/usage-data'
import type { UsageOverviewInput, UsageProviderOverview } from './usage-overview-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export function createAntigravityProvider(
  input: UsageOverviewInput['antigravity'],
  _t?: Translate
): UsageProviderOverview {
  const summary = input?.summary
  return {
    measuredUsageEvents: summary?.measuredUsageEvents ?? 0,
    missingUsageEvents: summary?.missingUsageEvents ?? 0,
    id: 'antigravity',
    label: 'Antigravity',
    enabled: input?.scanState?.enabled ?? false,
    isScanning: input?.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyAntigravityData ?? false,
    lastScanCompletedAt: input?.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input?.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'events',
    activityCount: summary?.events ?? 0,
    totalTokens: summary?.totalTokens ?? 0,
    newInputTokens: summary ? inputTokenBreakdown(summary).uncachedInputTokens : 0,
    outputTokens: summary?.outputTokens ?? 0,
    cacheWriteTokens: summary?.cacheWriteInputTokens ?? 0,
    cacheTokens: summary?.cachedInputTokens ?? 0,
    estimatedCostUsd: summary?.estimatedCostUsd ?? null,
    hasPartialCost: false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null
  }
}

export function createClaudeProvider(
  input: UsageOverviewInput['claude'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  return {
    id: 'claude',
    costDetails: summary?.costDetails,
    label: t('auto.components.stats.usage.overview.model.544d6d4c16', 'Claude'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyClaudeData ?? input.scanState?.hasAnyClaudeData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'turns',
    activityCount: summary?.turns ?? 0,
    totalTokens: summary
      ? summary.inputTokens +
        summary.outputTokens +
        summary.cacheReadTokens +
        summary.cacheWriteTokens
      : 0,
    newInputTokens: summary?.inputTokens ?? 0,
    outputTokens: summary?.outputTokens ?? 0,
    cacheWriteTokens: summary?.cacheWriteTokens ?? 0,
    cacheTokens: summary ? summary.cacheReadTokens + summary.cacheWriteTokens : 0,
    estimatedCostUsd: summary?.estimatedCostUsd ?? null,
    hasPartialCost: summary?.hasUnpricedModels ?? false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null
  }
}

export function createCodexProvider(
  input: UsageOverviewInput['codex'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  return {
    id: 'codex',
    costDetails: summary?.costDetails,
    label: t('auto.components.stats.usage.overview.model.eb220d193b', 'Codex'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyCodexData ?? input.scanState?.hasAnyCodexData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'events',
    activityCount: summary?.events ?? 0,
    totalTokens: summary?.totalTokens ?? 0,
    newInputTokens: summary ? inputTokenBreakdown(summary).uncachedInputTokens : 0,
    outputTokens: summary?.outputTokens ?? 0,
    cacheWriteTokens: 0,
    cacheTokens: summary?.cachedInputTokens ?? 0,
    estimatedCostUsd: summary?.estimatedCostUsd ?? null,
    hasPartialCost: summary?.hasUnpricedModels ?? false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null
  }
}

export function createOpenCodeProvider(
  input: UsageOverviewInput['opencode'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  return {
    id: 'opencode',
    label: t('auto.components.stats.usage.overview.model.bc474051e5', 'OpenCode'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyOpenCodeData ?? input.scanState?.hasAnyOpenCodeData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'events',
    activityCount: summary?.events ?? 0,
    totalTokens: summary?.totalTokens ?? 0,
    newInputTokens: summary ? inputTokenBreakdown(summary).uncachedInputTokens : 0,
    outputTokens: summary?.outputTokens ?? 0,
    cacheWriteTokens: summary?.cacheWriteInputTokens ?? 0,
    cacheTokens: summary?.cachedInputTokens ?? 0,
    estimatedCostUsd: summary?.estimatedCostUsd ?? null,
    hasPartialCost: false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null
  }
}

export function createMuseProvider(
  input: UsageOverviewInput['muse'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  return {
    id: 'muse',
    label: t('auto.lib.agent.catalog.muse_label', 'Muse'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyMuseData ?? input.scanState?.hasAnyMuseData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'events',
    activityCount: summary?.events ?? 0,
    totalTokens: summary?.totalTokens ?? 0,
    newInputTokens: summary ? inputTokenBreakdown(summary).uncachedInputTokens : 0,
    outputTokens: summary?.outputTokens ?? 0,
    cacheWriteTokens: 0,
    cacheTokens: summary?.cachedInputTokens ?? 0,
    // Muse logs carry no price.
    estimatedCostUsd: null,
    hasPartialCost: false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null
  }
}
