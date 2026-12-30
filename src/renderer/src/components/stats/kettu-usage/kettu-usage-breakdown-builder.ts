import type { UsageBillingBreakdownModel } from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import type { UsageLogEntry } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { BILLING_COLORS } from '../token-usage-breakdown/billing-breakdown-display'
import type { UsageOverviewModelRow } from '../usage-overview-types'
import { extractLogEntryTokens } from './kettu-usage-model-helpers'
import {
  donutColorAt,
  KETTU_PROVIDER_COLORS,
  KETTU_PROVIDER_LABELS,
  KETTU_PROVIDER_ORDER,
  KETTU_TOKEN_PART_COLORS
} from './kettu-usage-palette'
import type {
  KettuBreakdownGroup,
  KettuBreakdownItem,
  KettuTokenParts,
  KettuTrendSeriesValue
} from './kettu-usage-types'

function finalizeBreakdown(items: Omit<KettuBreakdownItem, 'share'>[]): KettuBreakdownItem[] {
  const sorted = [...items].sort((a, b) => b.tokens - a.tokens)
  const total = sorted.reduce((sum, item) => sum + item.tokens, 0)
  return sorted.map((item) => ({ ...item, share: total > 0 ? item.tokens / total : 0 }))
}

export function buildKettuBreakdowns(params: {
  useLogsForPrimary: boolean
  windowLogs: readonly UsageLogEntry[]
  modelRows: readonly UsageOverviewModelRow[]
  billing: UsageBillingBreakdownModel
  seriesTotals: Readonly<Record<string, KettuTrendSeriesValue>>
  parts: KettuTokenParts
}): Record<KettuBreakdownGroup, KettuBreakdownItem[]> {
  const { useLogsForPrimary, windowLogs, modelRows, billing, seriesTotals, parts } = params

  const modelMap = new Map<
    string,
    { label: string; tokens: number; requests: number; cost: number; hasCost: boolean }
  >()
  if (useLogsForPrimary || modelRows.length === 0) {
    for (const entry of windowLogs) {
      const key = entry.model?.trim() || '__unknown__'
      const cur = modelMap.get(key) ?? {
        label: entry.model?.trim() || 'Unknown',
        tokens: 0,
        requests: 0,
        cost: 0,
        hasCost: false
      }
      cur.tokens += extractLogEntryTokens(entry).total
      cur.requests += 1
      if (typeof entry.costUsd === 'number' && Number.isFinite(entry.costUsd)) {
        cur.cost += entry.costUsd
        cur.hasCost = true
      }
      modelMap.set(key, cur)
    }
  } else {
    for (const row of modelRows) {
      const cur = modelMap.get(row.key) ?? {
        label: row.label,
        tokens: 0,
        requests: 0,
        cost: 0,
        hasCost: false
      }
      cur.tokens += row.tokens
      cur.requests += row.records
      if (row.estimatedCostUsd !== null) {
        cur.cost += row.estimatedCostUsd
        cur.hasCost = true
      }
      modelMap.set(row.key, cur)
    }
  }

  const model = finalizeBreakdown(
    [...modelMap.entries()].map(([key, v], idx) => ({
      key,
      label: v.label,
      mono: key !== '__unknown__',
      color: donutColorAt(idx),
      tokens: v.tokens,
      requests: v.requests,
      cost: v.hasCost ? v.cost : null
    }))
  )

  const billingRows = billing.groups.flatMap((group) => group.rows)
  const billingItems = finalizeBreakdown(
    billingRows.map((row) => ({
      key: row.key,
      label: row.label,
      detail: row.detail ?? undefined,
      color: BILLING_COLORS[row.billing],
      tokens: row.totalTokens,
      requests: row.records,
      cost: row.costUsd,
      billing: row.billing
    }))
  )

  const agent = finalizeBreakdown(
    KETTU_PROVIDER_ORDER.flatMap((id) => {
      const val = seriesTotals[id]
      if (!val || (val.tokens <= 0 && val.requests <= 0)) {
        return []
      }
      return [
        {
          key: id,
          label: KETTU_PROVIDER_LABELS[id],
          color: KETTU_PROVIDER_COLORS[id],
          tokens: val.tokens,
          requests: val.requests,
          cost: val.cost > 0 ? val.cost : null
        }
      ]
    })
  )

  const typeKeys: readonly (keyof KettuTokenParts)[] = [
    'cacheRead',
    'input',
    'output',
    'cacheWrite'
  ]
  const type = finalizeBreakdown(
    typeKeys
      .filter((key) => parts[key] > 0)
      .map((key) => ({
        key,
        label: key,
        color: KETTU_TOKEN_PART_COLORS[key],
        tokens: parts[key],
        requests: 0,
        cost: null
      }))
  )

  return { model, billing: billingItems, agent, type }
}
