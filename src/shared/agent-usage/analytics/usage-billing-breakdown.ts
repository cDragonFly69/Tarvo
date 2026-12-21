import type { UsageBillingSource, UsageLogEntry } from './usage-log-types'
import {
  classifyUsageBilling,
  resolveUsageBillingRowIdentity,
  USAGE_LOG_PROVIDER_ORDER,
  type UsageBillingContext,
  type UsageBillingRowIdentity
} from './usage-billing-classification'
import type { UsageBillingProviderOption } from './usage-billing-provider-option'
import { localUsageDayKey, resolveUsageBillingTimeWindow } from './usage-billing-time-window'
import type {
  UsageBillingBreakdownFilter,
  UsageBillingBreakdownGroup,
  UsageBillingBreakdownModel,
  UsageBillingBreakdownRow,
  UsageBillingRecord
} from './usage-billing-types'

export {
  localUsageDayKey,
  localUsageDayKeyForTime,
  resolveUsageBillingTimeWindow
} from './usage-billing-time-window'
export type {
  UsageBillingBreakdownFilter,
  UsageBillingBreakdownGroup,
  UsageBillingBreakdownModel,
  UsageBillingBreakdownRow,
  UsageBillingBreakdownSummary,
  UsageBillingDailyPoint,
  UsageBillingRange,
  UsageBillingRecord,
  UsageBillingSourceFilter,
  UsageBillingTimeWindow
} from './usage-billing-types'
export type { UsageBillingProviderOption } from './usage-billing-provider-option'

function nonNegative(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function finiteCost(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function tokensForEntry(entry: UsageLogEntry) {
  const inputTokens = nonNegative(entry.inputTokens)
  const outputTokens = nonNegative(entry.outputTokens)
  const cachedTokens = nonNegative(entry.cachedInputTokens) + nonNegative(entry.cacheWriteTokens)
  const componentTotal = inputTokens + outputTokens + cachedTokens
  const reportedTotal = nonNegative(entry.totalTokens)
  return {
    inputTokens,
    outputTokens,
    cachedTokens,
    totalTokens: Math.max(componentTotal, reportedTotal)
  }
}

type RowAccumulator = {
  option: UsageBillingProviderOption
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  totalTokens: number
  records: number
  costUsd: number | null
  hasUnpricedUsage: boolean
  latestTime: number
  lastUsedAt: string
}

type IdentityAccumulator = {
  option: UsageBillingProviderOption
  totalTokens: number
}

type TotalsAccumulator = {
  totalTokens: number
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  subscriptionTokens: number
  subscriptionCostUsd: number | null
  subscriptionHasCost: boolean
  apiTokens: number
  apiCostUsd: number | null
  apiHasCost: boolean
  apiHasUnpricedUsage: boolean
  records: number
}

function optionFromIdentity(
  entry: UsageLogEntry,
  billing: UsageBillingSource,
  identity: UsageBillingRowIdentity
): UsageBillingProviderOption {
  return {
    key: identity.key,
    provider: entry.provider,
    billing,
    label: identity.label,
    detail: identity.detail
  }
}

function addCost(current: number | null, incoming: number | null): number | null {
  return incoming === null ? current : (current ?? 0) + incoming
}

function collectProviderOptions(
  entries: readonly UsageLogEntry[],
  context?: UsageBillingContext
): UsageBillingProviderOption[] {
  const options = new Map<string, IdentityAccumulator>()
  for (const entry of entries) {
    const billing = classifyUsageBilling(entry, context)
    const identity = resolveUsageBillingRowIdentity(entry, billing, context)
    const tokens = tokensForEntry(entry).totalTokens
    const existing = options.get(identity.key)
    if (existing) {
      existing.totalTokens += tokens
    } else {
      options.set(identity.key, {
        option: optionFromIdentity(entry, billing, identity),
        totalTokens: tokens
      })
    }
  }
  const order = new Map(USAGE_LOG_PROVIDER_ORDER.map((provider, index) => [provider, index]))
  return [...options.values()]
    .toSorted(
      (left: IdentityAccumulator, right: IdentityAccumulator) =>
        Number(left.option.billing === 'api') - Number(right.option.billing === 'api') ||
        right.totalTokens - left.totalTokens ||
        left.option.label.localeCompare(right.option.label) ||
        (order.get(left.option.provider) ?? 0) - (order.get(right.option.provider) ?? 0)
    )
    .map((entry) => entry.option)
}

export function buildUsageBillingBreakdown(
  entries: readonly UsageLogEntry[],
  filter: UsageBillingBreakdownFilter,
  context?: UsageBillingContext
): UsageBillingBreakdownModel {
  const window = resolveUsageBillingTimeWindow(filter)
  const rows = new Map<string, RowAccumulator>()
  const days = new Map<string, { subscriptionTokens: number; apiTokens: number }>()
  const recent: UsageBillingRecord[] = []
  const totals: TotalsAccumulator = {
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    subscriptionTokens: 0,
    subscriptionCostUsd: null,
    subscriptionHasCost: false,
    apiTokens: 0,
    apiCostUsd: null,
    apiHasCost: false,
    apiHasUnpricedUsage: false,
    records: 0
  }

  for (const entry of entries) {
    const time = Date.parse(entry.timestamp)
    if (!Number.isFinite(time) || time < window.startMs || time >= window.endMs) {
      continue
    }
    const billing = classifyUsageBilling(entry, context)
    if (filter.source !== 'all' && billing !== filter.source) {
      continue
    }
    const identity = resolveUsageBillingRowIdentity(entry, billing, context)
    if (filter.provider !== 'all' && identity.key !== filter.provider) {
      continue
    }
    const tokens = tokensForEntry(entry)
    const costUsd = finiteCost(entry.costUsd)
    const model = entry.model?.trim() || null
    const day = localUsageDayKey(new Date(time))

    const row = rows.get(identity.key) ?? {
      option: optionFromIdentity(entry, billing, identity),
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      records: 0,
      costUsd: null,
      hasUnpricedUsage: false,
      latestTime: time,
      lastUsedAt: entry.timestamp
    }
    row.inputTokens += tokens.inputTokens
    row.outputTokens += tokens.outputTokens
    row.cachedTokens += tokens.cachedTokens
    row.totalTokens += tokens.totalTokens
    row.records += 1
    row.costUsd = addCost(row.costUsd, costUsd)
    row.hasUnpricedUsage ||= costUsd === null && tokens.totalTokens > 0
    if (time > row.latestTime) {
      row.latestTime = time
      row.lastUsedAt = entry.timestamp
    }
    rows.set(identity.key, row)

    const dayAccumulator = days.get(day) ?? { subscriptionTokens: 0, apiTokens: 0 }
    if (billing === 'subscription') {
      dayAccumulator.subscriptionTokens += tokens.totalTokens
      totals.subscriptionTokens += tokens.totalTokens
      totals.subscriptionCostUsd = addCost(totals.subscriptionCostUsd, costUsd)
      totals.subscriptionHasCost ||= costUsd !== null
    } else {
      dayAccumulator.apiTokens += tokens.totalTokens
      totals.apiTokens += tokens.totalTokens
      totals.apiCostUsd = addCost(totals.apiCostUsd, costUsd)
      totals.apiHasCost ||= costUsd !== null
      totals.apiHasUnpricedUsage ||= costUsd === null && tokens.totalTokens > 0
    }
    days.set(day, dayAccumulator)

    totals.inputTokens += tokens.inputTokens
    totals.outputTokens += tokens.outputTokens
    totals.cachedTokens += tokens.cachedTokens
    totals.totalTokens += tokens.totalTokens
    totals.records += 1

    recent.push({
      id: entry.id,
      timestamp: entry.timestamp,
      time,
      provider: entry.provider,
      billing,
      rowKey: identity.key,
      label: identity.label,
      detail: identity.detail,
      model,
      ...tokens,
      costUsd
    })
  }

  const totalTokens = totals.totalTokens
  const breakdownRows: UsageBillingBreakdownRow[] = [...rows.values()]
    .map((row) => ({
      ...row.option,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      cachedTokens: row.cachedTokens,
      totalTokens: row.totalTokens,
      share: totalTokens > 0 ? row.totalTokens / totalTokens : 0,
      records: row.records,
      costUsd: row.costUsd,
      hasUnpricedUsage: row.hasUnpricedUsage,
      lastUsedAt: row.lastUsedAt
    }))
    .toSorted(
      (left, right) =>
        right.totalTokens - left.totalTokens ||
        left.label.localeCompare(right.label) ||
        left.key.localeCompare(right.key)
    )

  const groups: UsageBillingBreakdownGroup[] = (['subscription', 'api'] as const).map((billing) => {
    const groupRows = breakdownRows.filter((row) => row.billing === billing)
    const groupCost = groupRows.reduce<number | null>((sum, row) => addCost(sum, row.costUsd), null)
    return {
      billing,
      rows: groupRows,
      totalTokens: groupRows.reduce((sum, row) => sum + row.totalTokens, 0),
      costUsd: groupCost
    }
  })

  return {
    window,
    summary: {
      totalTokens,
      inputTokens: totals.inputTokens,
      outputTokens: totals.outputTokens,
      cachedTokens: totals.cachedTokens,
      subscriptionTokens: totals.subscriptionTokens,
      subscriptionShare: totalTokens > 0 ? totals.subscriptionTokens / totalTokens : 0,
      subscriptionCostUsd: totals.subscriptionHasCost ? totals.subscriptionCostUsd : null,
      apiTokens: totals.apiTokens,
      apiShare: totalTokens > 0 ? totals.apiTokens / totalTokens : 0,
      apiCostUsd: totals.apiHasCost ? totals.apiCostUsd : null,
      apiHasUnpricedUsage: totals.apiHasUnpricedUsage,
      records: totals.records
    },
    groups,
    daily: window.days.map((day) => {
      const point = days.get(day) ?? { subscriptionTokens: 0, apiTokens: 0 }
      return {
        day,
        subscriptionTokens: point.subscriptionTokens,
        apiTokens: point.apiTokens,
        totalTokens: point.subscriptionTokens + point.apiTokens
      }
    }),
    recent: recent.toSorted(
      (left, right) => right.time - left.time || left.id.localeCompare(right.id)
    ),
    providerOptions: collectProviderOptions(entries, context)
  }
}
