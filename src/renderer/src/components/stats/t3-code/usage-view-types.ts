/* oxlint-disable typescript/consistent-type-definitions -- Keep the upstream view contract declarations. */
// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.
export interface ProviderTotals {
  readonly costKnown?: boolean
  readonly tokensKnown?: boolean
  readonly provider: UsageProviderKind
  readonly costUsd: number
  readonly totalTokens: number
  readonly records: number
  readonly sessions: number
  readonly costShare: number
  readonly tokenShare: number
}

export interface ModelTotals {
  readonly model: string
  readonly provider: UsageProviderKind
  readonly costUsd: number
  readonly totalTokens: number
  readonly tokens: UsageTokenTotals
  readonly records: number
  readonly unpricedRecords: number
  readonly unpricedTokens: number
  readonly costShare: number
  readonly tokenShare: number
}

/** When every record lacks rates, costUsd is unknown and must not be displayed as a dollar figure. */
export function isModelCostUnknown(model: ModelTotals): boolean {
  return model.records > 0 && model.unpricedRecords >= model.records
}

export interface DailyTotals {
  readonly day: string
  readonly costKnown?: boolean
  readonly costUsd: number
  readonly totalTokens: number
  readonly byProvider: ReadonlyMap<
    UsageProviderKind,
    { costKnown?: boolean; costUsd: number; totalTokens: number }
  >
}

export interface HourlyTotals {
  readonly day: string
  readonly hourStart: string
  readonly costKnown?: boolean
  readonly costUsd: number
  readonly totalTokens: number
  readonly byProvider: ReadonlyMap<
    UsageProviderKind,
    { costKnown?: boolean; costUsd: number; totalTokens: number }
  >
}

export interface CostQuality {
  readonly providerReportedShare: number
  readonly modelPricedShare: number
  readonly unpricedShare: number
  readonly cacheSavingsUsd: number | null
}

export interface CategoryCost {
  readonly input: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly output: number
  readonly unsplit: number
}

export interface SpeedCost {
  readonly standard: number
  readonly fast: number
  readonly ultrafast: number
  readonly premium: number
}

export interface MergedUsage {
  readonly costKnown?: boolean
  readonly costUsd: number
  readonly totalTokens: number
  readonly sessions: number
  readonly uncachedInputTokens: number
  readonly cachedInputTokens: number
  readonly cacheCreationTokens: number
  readonly outputTokens: number
  readonly providers: readonly ProviderTotals[]
  readonly models: readonly ModelTotals[]
  readonly daily: readonly DailyTotals[]
  readonly hourly: readonly HourlyTotals[]
  readonly costQuality: CostQuality
  readonly categoryCost: CategoryCost
  readonly speedCost: SpeedCost
}
export type UsageProviderKind =
  | 'codex'
  | 'claude'
  | 'grok'
  | 'cursor'
  | 'opencode'
  | 'antigravity'
  | 'pi'
  | 'muse'
export type UsageTokenTotals = {
  uncachedInputTokens: number
  cachedInputTokens: number
  cacheCreationTokens: number
  outputTokens: number
  reasoningTokens: number
}
export interface UsageChartWindow {
  readonly days: readonly string[]
  readonly hours: readonly string[]
  readonly resolution: 'day' | 'hour'
  readonly timeZone: string
  readonly referenceTime: string | undefined
  readonly hour12: boolean
}
