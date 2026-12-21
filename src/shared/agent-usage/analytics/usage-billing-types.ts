import type { UsageBillingSource, UsageLogProvider } from './usage-log-types'
import type { UsageBillingProviderOption } from './usage-billing-provider-option'

export type UsageBillingRange = 'today' | '7d' | 'month' | 'custom'
export type UsageBillingSourceFilter = 'all' | UsageBillingSource

export type UsageBillingBreakdownFilter = {
  range: UsageBillingRange
  source: UsageBillingSourceFilter
  /** Row key from `providerOptions`, or `all`. */
  provider: string
  customStart?: string
  customEnd?: string
  now?: number
}

export type UsageBillingTimeWindow = {
  startMs: number
  endMs: number
  startDay: string
  endDay: string
  days: readonly string[]
}

export type UsageBillingBreakdownRow = UsageBillingProviderOption & {
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  totalTokens: number
  share: number
  records: number
  costUsd: number | null
  hasUnpricedUsage: boolean
  lastUsedAt: string
}

export type UsageBillingBreakdownGroup = {
  billing: UsageBillingSource
  rows: readonly UsageBillingBreakdownRow[]
  totalTokens: number
  costUsd: number | null
}

export type UsageBillingDailyPoint = {
  day: string
  subscriptionTokens: number
  apiTokens: number
  totalTokens: number
}

export type UsageBillingRecord = {
  id: string
  timestamp: string
  time: number
  provider: UsageLogProvider
  billing: UsageBillingSource
  rowKey: string
  label: string
  detail: string | null
  model: string | null
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  totalTokens: number
  costUsd: number | null
}

export type UsageBillingBreakdownSummary = {
  totalTokens: number
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  subscriptionTokens: number
  subscriptionShare: number
  subscriptionCostUsd: number | null
  apiTokens: number
  apiShare: number
  apiCostUsd: number | null
  apiHasUnpricedUsage: boolean
  records: number
}

export type UsageBillingBreakdownModel = {
  window: UsageBillingTimeWindow
  summary: UsageBillingBreakdownSummary
  groups: readonly UsageBillingBreakdownGroup[]
  daily: readonly UsageBillingDailyPoint[]
  recent: readonly UsageBillingRecord[]
  providerOptions: readonly UsageBillingProviderOption[]
}
