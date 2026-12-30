import {
  classifyUsageBilling,
  resolveUsageBillingRowIdentity
} from '../../../../../shared/agent-usage/analytics/usage-billing-classification'
import { localUsageDayKey } from '../../../../../shared/agent-usage/analytics/usage-billing-time-window'
import type { UsageLogEntry } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { extractLogEntryTokens, nonNegativeNum } from './kettu-usage-model-helpers'
import type { BuildKettuUsageInput, KettuTrendSeriesValue } from './kettu-usage-types'

export type DailyBucket = {
  tokens: number
  requests: number
  cost: number
  hasCost: boolean
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  bySeries: Record<string, KettuTrendSeriesValue>
}

export type ClockHourBucket = {
  hour: number
  tokens: number
  requests: number
  cost: number
  bySeries: Record<string, KettuTrendSeriesValue>
}

export function emptyDailyBucket(): DailyBucket {
  return {
    tokens: 0,
    requests: 0,
    cost: 0,
    hasCost: false,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    bySeries: {}
  }
}

export function addSeriesTotals(
  bucket: Record<string, KettuTrendSeriesValue>,
  seriesId: string,
  tokens: number,
  requests: number,
  cost: number
): void {
  const existing = bucket[seriesId] ?? { tokens: 0, requests: 0, cost: 0 }
  existing.tokens += tokens
  existing.requests += requests
  existing.cost += cost
  bucket[seriesId] = existing
}

export function matchesEntryFilters(
  entry: UsageLogEntry,
  input: BuildKettuUsageInput,
  includeBillingAndModel: boolean
): boolean {
  const { filters, billingContext } = input
  if (filters.agent !== 'all' && entry.provider !== filters.agent) {
    return false
  }
  if (!includeBillingAndModel) {
    return true
  }
  if (filters.model !== null && (entry.model?.trim() || '__unknown__') !== filters.model) {
    return false
  }
  if (filters.billingSource !== 'all' || filters.billingEntityKey !== 'all') {
    const billing = classifyUsageBilling(entry, billingContext)
    if (filters.billingSource !== 'all' && billing !== filters.billingSource) {
      return false
    }
    if (filters.billingEntityKey !== 'all') {
      const identity = resolveUsageBillingRowIdentity(entry, billing, billingContext)
      if (identity.key !== filters.billingEntityKey) {
        return false
      }
    }
  }
  return true
}

export function buildDailyMapFromOverview(
  input: BuildKettuUsageInput,
  logRows: readonly UsageLogEntry[]
): Map<string, DailyBucket> {
  const map = new Map<string, DailyBucket>()
  for (const day of input.overview.daily) {
    const bucket = emptyDailyBucket()
    bucket.tokens = nonNegativeNum(day.totalTokens)
    if (day.costUsd !== null && Number.isFinite(day.costUsd)) {
      bucket.cost = day.costUsd
      bucket.hasCost = true
    }
    for (const [provider, totals] of day.byProvider.entries()) {
      addSeriesTotals(
        bucket.bySeries,
        provider,
        nonNegativeNum(totals.totalTokens),
        0,
        totals.costUsd !== null && Number.isFinite(totals.costUsd) ? totals.costUsd : 0
      )
    }
    map.set(day.day, bucket)
  }
  for (const entry of logRows) {
    const time = Date.parse(entry.timestamp)
    if (!Number.isFinite(time)) {
      continue
    }
    const dayKey = localUsageDayKey(new Date(time))
    const bucket = map.get(dayKey) ?? emptyDailyBucket()
    bucket.requests += 1
    addSeriesTotals(bucket.bySeries, entry.provider, 0, 1, 0)
    map.set(dayKey, bucket)
  }
  return map
}

export function buildDailyMapFromLogs(logRows: readonly UsageLogEntry[]): Map<string, DailyBucket> {
  const map = new Map<string, DailyBucket>()
  for (const entry of logRows) {
    const time = Date.parse(entry.timestamp)
    if (!Number.isFinite(time)) {
      continue
    }
    const dayKey = localUsageDayKey(new Date(time))
    const bucket = map.get(dayKey) ?? emptyDailyBucket()
    const tokens = extractLogEntryTokens(entry)
    const cost =
      typeof entry.costUsd === 'number' && Number.isFinite(entry.costUsd) ? entry.costUsd : null
    bucket.tokens += tokens.total
    bucket.requests += 1
    bucket.input += tokens.input
    bucket.output += tokens.output
    bucket.cacheRead += tokens.cacheRead
    bucket.cacheWrite += tokens.cacheWrite
    if (cost !== null) {
      bucket.cost += cost
      bucket.hasCost = true
    }
    addSeriesTotals(bucket.bySeries, entry.provider, tokens.total, 1, cost ?? 0)
    map.set(dayKey, bucket)
  }
  return map
}

export function buildClockHours(
  windowLogs: readonly UsageLogEntry[],
  hourly: BuildKettuUsageInput['hourly'],
  useLogsForPrimary: boolean
): ClockHourBucket[] {
  const clockHours: ClockHourBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    tokens: 0,
    requests: 0,
    cost: 0,
    bySeries: {}
  }))
  for (const entry of windowLogs) {
    const slot = clockHours[new Date(Date.parse(entry.timestamp)).getHours()]!
    const tokens = extractLogEntryTokens(entry)
    const cost =
      typeof entry.costUsd === 'number' && Number.isFinite(entry.costUsd) ? entry.costUsd : 0
    slot.tokens += tokens.total
    slot.requests += 1
    slot.cost += cost
    addSeriesTotals(slot.bySeries, entry.provider, tokens.total, 1, cost)
  }
  if (!useLogsForPrimary && windowLogs.length === 0 && hourly.length > 0) {
    for (const point of hourly) {
      const slot = clockHours[new Date(point.hourStart).getHours()]
      if (!slot) {
        continue
      }
      slot.tokens += nonNegativeNum(point.totalTokens)
      slot.cost += nonNegativeNum(point.costUsd)
      for (const [provider, totals] of point.byProvider.entries()) {
        addSeriesTotals(
          slot.bySeries,
          provider,
          nonNegativeNum(totals.totalTokens),
          0,
          nonNegativeNum(totals.costUsd)
        )
      }
    }
  }
  return clockHours
}
