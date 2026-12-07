import { useMemo } from 'react'
import type { ClaudeUsageSnapshot } from '../../../../shared/agent-usage/analytics/claude-usage-types'
import type { CodexUsageSnapshot } from '../../../../shared/agent-usage/analytics/codex-usage-types'
import type { OpenCodeUsageSnapshot } from '../../../../shared/agent-usage/analytics/opencode-usage-types'
import type { MuseUsageSnapshot } from '../../../../shared/agent-usage/analytics/muse-usage-types'
import type {
  UsageDisplayMetric,
  UsageOverviewModelRow,
  UsageProviderSelection
} from './usage-overview-types'
import { inputTokenBreakdown } from './t3-code/usage-data'
import { modelUsageHistory } from './t3-code/usage-hourly-data'

export function buildUsageModelRows(
  input: {
    claude: ClaudeUsageSnapshot['modelBreakdown']
    codex: CodexUsageSnapshot['modelBreakdown']
    antigravity?: CodexUsageSnapshot['modelBreakdown']
    opencode: OpenCodeUsageSnapshot['modelBreakdown']
    muse: MuseUsageSnapshot['modelBreakdown']
  },
  providerFilter: UsageProviderSelection,
  metric: UsageDisplayMetric
): UsageOverviewModelRow[] {
  const rows: UsageOverviewModelRow[] = [
    ...input.claude.map((row) => ({
      ...modelUsageHistory('claude', row),
      key: `claude:${row.key}`,
      records: row.turns,
      costDetails: row.costDetails,
      label: row.label,
      providerId: 'claude' as const,
      tokenBreakdown: {
        uncachedInputTokens: row.inputTokens,
        cachedInputTokens: row.cacheReadTokens,
        cacheCreationTokens: row.cacheWriteTokens,
        outputTokens: row.outputTokens
      },
      tokens: row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens,
      estimatedCostUsd: row.estimatedCostUsd,
      hasInferredPricing: false
    })),
    ...input.codex.map((row) => ({
      ...modelUsageHistory('codex', row),
      key: `codex:${row.key}`,
      records: row.events,
      costDetails: row.costDetails,
      label: row.label,
      providerId: 'codex' as const,
      tokenBreakdown: inputTokenBreakdown(row),
      tokens: row.totalTokens,
      estimatedCostUsd: row.estimatedCostUsd,
      hasInferredPricing: row.hasInferredPricing
    })),
    ...(input.antigravity ?? []).map((row) => ({
      ...modelUsageHistory('antigravity', row),
      key: `antigravity:${row.key}`,
      records: row.events,
      label: row.label,
      providerId: 'antigravity' as const,
      tokenBreakdown: inputTokenBreakdown(row),
      tokens: row.totalTokens,
      estimatedCostUsd: row.estimatedCostUsd,
      hasInferredPricing: false
    })),
    ...input.opencode.map((row) => ({
      ...modelUsageHistory('opencode', row),
      key: `opencode:${row.key}`,
      records: row.events,
      label: row.label,
      providerId: 'opencode' as const,
      tokenBreakdown: inputTokenBreakdown(row),
      tokens: row.totalTokens,
      estimatedCostUsd: row.estimatedCostUsd,
      hasInferredPricing: false
    })),
    ...input.muse.map((row) => ({
      ...modelUsageHistory('muse', row),
      key: `muse:${row.key}`,
      records: row.events,
      label: row.label,
      providerId: 'muse' as const,
      tokenBreakdown: inputTokenBreakdown(row),
      tokens: row.totalTokens,
      estimatedCostUsd: null,
      hasInferredPricing: false
    }))
  ]
  return rows
    .filter(
      (row) =>
        providerFilter === 'all' ||
        (typeof providerFilter === 'string'
          ? row.providerId === providerFilter
          : providerFilter.has(row.providerId))
    )
    .sort((left, right) =>
      metric === 'cost'
        ? (right.estimatedCostUsd ?? -1) - (left.estimatedCostUsd ?? -1)
        : right.tokens - left.tokens
    )
}

export function useUsageModelRows(
  input: Parameters<typeof buildUsageModelRows>[0],
  providerFilter: UsageProviderSelection,
  metric: UsageDisplayMetric
) {
  const { claude, codex, opencode, muse, antigravity } = input
  return useMemo(
    () =>
      buildUsageModelRows({ claude, codex, opencode, muse, antigravity }, providerFilter, metric),
    [claude, codex, opencode, muse, antigravity, providerFilter, metric]
  )
}
