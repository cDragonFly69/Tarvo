import { buildUsageBillingBreakdown } from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import { localUsageDayKey } from '../../../../../shared/agent-usage/analytics/usage-billing-time-window'
import { buildKettuBreakdowns } from './kettu-usage-breakdown-builder'
import {
  addSeriesTotals,
  buildClockHours,
  buildDailyMapFromLogs,
  buildDailyMapFromOverview,
  matchesEntryFilters
} from './kettu-usage-buckets'
import {
  buildHeatmapModel,
  buildTimeOfDayModel,
  extractLogEntryTokens,
  parseDayKeyToLocalDate,
  resolveKettuWindow,
  shiftLocalDay,
  startOfLocalDay
} from './kettu-usage-model-helpers'
import { KETTU_PROVIDER_ORDER } from './kettu-usage-palette'
import type {
  BuildKettuUsageInput,
  KettuHeroDay,
  KettuTokenParts,
  KettuTrendBar,
  KettuTrendSeriesValue,
  KettuUsageViewModel
} from './kettu-usage-types'

function computeDelta(current: number, previous: number | null): number | null {
  return previous !== null && previous > 0 ? (current - previous) / previous : null
}

function shortDayLabel(dayKey: string): string {
  const date = parseDayKeyToLocalDate(dayKey)
  return date ? `${date.getMonth() + 1}/${date.getDate()}` : dayKey.slice(5)
}

export function buildKettuUsageViewModel(input: BuildKettuUsageInput): KettuUsageViewModel {
  const { overview, modelRows, hourly, logRows, billingContext, filters, now } = input
  const hasFilteredBillingOrModel =
    filters.billingSource !== 'all' || filters.billingEntityKey !== 'all' || filters.model !== null
  const useLogsForPrimary =
    hasFilteredBillingOrModel ||
    filters.range === 'custom' ||
    (!overview.hasAnyData && logRows.length > 0)

  const agentOnlyLogs = logRows.filter((entry) => matchesEntryFilters(entry, input, false))
  const filteredLogs = logRows.filter((entry) => matchesEntryFilters(entry, input, true))
  const overviewDailyMap = buildDailyMapFromOverview(input, agentOnlyLogs)
  const activeDailyMap = useLogsForPrimary ? buildDailyMapFromLogs(filteredLogs) : overviewDailyMap

  const earliestDayKey = [...activeDailyMap.keys()].sort()[0] ?? null
  const window = resolveKettuWindow(
    filters.range,
    filters.customStart,
    filters.customEnd,
    earliestDayKey,
    now
  )

  const billing = buildUsageBillingBreakdown(
    agentOnlyLogs.filter(
      (entry) => filters.model === null || (entry.model?.trim() || '__unknown__') === filters.model
    ),
    {
      range: 'custom',
      customStart: window.startDay,
      customEnd: window.endDay,
      source: filters.billingSource,
      provider: filters.billingEntityKey,
      now
    },
    billingContext
  )

  const todayDate = startOfLocalDay(now)
  const todayKey = localUsageDayKey(todayDate)
  const heroSourceMap = overview.hasAnyData ? overviewDailyMap : buildDailyMapFromLogs(logRows)
  const heroDays: KettuHeroDay[] = []
  let last30Tokens = 0
  let last30CostSum = 0
  let last30HasCost = false
  for (let i = 29; i >= 0; i--) {
    const dk = localUsageDayKey(shiftLocalDay(todayDate, -i))
    const b = heroSourceMap.get(dk)
    const cost = b?.hasCost ? b.cost : null
    heroDays.push({ dayKey: dk, tokens: b?.tokens ?? 0, requests: b?.requests ?? 0, cost })
    last30Tokens += b?.tokens ?? 0
    if (cost !== null) {
      last30CostSum += cost
      last30HasCost = true
    }
  }

  const windowLogs = filteredLogs.filter((entry) => {
    const t = Date.parse(entry.timestamp)
    return Number.isFinite(t) && t >= window.startMs && t < window.endMs
  })
  const clockHours = buildClockHours(windowLogs, hourly, useLogsForPrimary)

  const isHourly = filters.range === 'today'
  const currentHour = new Date(now).getHours()
  const trendBars: KettuTrendBar[] = isHourly
    ? clockHours.map((slot) => ({
        key: `${todayKey}T${String(slot.hour).padStart(2, '0')}`,
        label: `${String(slot.hour).padStart(2, '0')}:00–${String((slot.hour + 1) % 24).padStart(2, '0')}:00`,
        shortLabel: `${slot.hour}`,
        fromMs: todayDate.getTime() + slot.hour * 3_600_000,
        isWeekend: false,
        isToday: slot.hour === currentHour,
        isFuture: slot.hour > currentHour,
        tokens: slot.tokens,
        requests: slot.requests,
        cost: slot.cost,
        bySeries: slot.bySeries
      }))
    : window.dayKeys.map((dk) => {
        const date = parseDayKeyToLocalDate(dk) ?? todayDate
        const b = activeDailyMap.get(dk)
        return {
          key: dk,
          label: dk,
          shortLabel: shortDayLabel(dk),
          fromMs: date.getTime(),
          isWeekend: date.getDay() === 0 || date.getDay() === 6,
          isToday: dk === todayKey,
          isFuture: date.getTime() > todayDate.getTime(),
          tokens: b?.tokens ?? 0,
          requests: b?.requests ?? 0,
          cost: b?.hasCost ? b.cost : 0,
          bySeries: b?.bySeries ?? {}
        }
      })

  const seriesTotals: Record<string, KettuTrendSeriesValue> = {}
  const parts: KettuTokenParts = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  let totalTokens = 0
  let totalRequests = 0
  let totalCostSum = 0
  let hasCost = false
  let activePeriods = 0
  const elapsedBars = trendBars.filter((bar) => !bar.isFuture)
  for (const bar of elapsedBars) {
    totalTokens += bar.tokens
    totalRequests += bar.requests
    if (bar.cost > 0) {
      totalCostSum += bar.cost
      hasCost = true
    }
    if (bar.tokens > 0 || bar.requests > 0) {
      activePeriods += 1
    }
    for (const [sid, val] of Object.entries(bar.bySeries)) {
      addSeriesTotals(seriesTotals, sid, val.tokens, val.requests, val.cost)
    }
  }
  if (useLogsForPrimary) {
    for (const entry of windowLogs) {
      const t = extractLogEntryTokens(entry)
      parts.input += t.input
      parts.output += t.output
      parts.cacheRead += t.cacheRead
      parts.cacheWrite += t.cacheWrite
      if (typeof entry.costUsd === 'number' && Number.isFinite(entry.costUsd)) {
        hasCost = true
      }
    }
  } else {
    parts.input = overview.newInputTokens
    parts.output = overview.outputTokens
    parts.cacheRead = overview.cacheTokens
    parts.cacheWrite = overview.cacheWriteTokens
    for (const dk of window.dayKeys) {
      if (activeDailyMap.get(dk)?.hasCost) {
        hasCost = true
      }
    }
    if (totalRequests === 0) {
      totalRequests = overview.providers.reduce(
        (sum, p) => sum + (p.activityCount || p.sessions),
        0
      )
    }
  }

  let prevTokens: number | null = null
  let prevRequests: number | null = null
  let prevCost: number | null = null
  if (filters.range !== 'all' && window.dayKeys.length > 0) {
    let pt = 0
    let pr = 0
    let pc = 0
    const startDate = parseDayKeyToLocalDate(window.startDay) ?? todayDate
    for (let i = 1; i <= window.dayKeys.length; i++) {
      const b = activeDailyMap.get(localUsageDayKey(shiftLocalDay(startDate, -i)))
      if (!b) {
        continue
      }
      pt += b.tokens
      pr += b.requests
      pc += b.cost
    }
    prevTokens = pt
    prevRequests = pr
    prevCost = pc
  }

  const seriesIds = KETTU_PROVIDER_ORDER.filter((id) => (seriesTotals[id]?.tokens ?? 0) > 0)
  const denom = Math.max(1, elapsedBars.length)
  const partTotal = parts.input + parts.output + parts.cacheRead + parts.cacheWrite

  return {
    window: {
      startMs: window.startMs,
      endMs: window.endMs,
      startDay: window.startDay,
      endDay: window.endDay
    },
    heroTile: {
      todayKey,
      todayTokens: heroDays.at(-1)?.tokens ?? 0,
      last30Tokens,
      last30Cost: last30HasCost ? last30CostSum : null,
      days: heroDays
    },
    kpis: {
      tokens: totalTokens,
      requests: totalRequests,
      cost: hasCost ? totalCostSum : null,
      hasPartialCost: overview.hasPartialCost,
      activePeriods,
      totalPeriods: elapsedBars.length,
      periodUnit: isHourly ? 'hour' : 'day',
      tokensDelta: computeDelta(totalTokens, prevTokens),
      requestsDelta: computeDelta(totalRequests, prevRequests),
      costDelta: hasCost ? computeDelta(totalCostSum, prevCost) : null,
      tokensSeries: elapsedBars.map((b) => b.tokens),
      requestsSeries: elapsedBars.map((b) => b.requests),
      costSeries: elapsedBars.map((b) => b.cost),
      sparkLabels: elapsedBars.map((b) => b.label),
      cacheShare: partTotal > 0 ? parts.cacheRead / partTotal : null,
      parts
    },
    trend: {
      unit: isHourly ? 'hour' : 'day',
      bars: trendBars,
      seriesIds,
      seriesTotals,
      averageTokens: totalTokens / denom,
      averageRequests: totalRequests / denom,
      averageCost: totalCostSum / denom
    },
    breakdown: buildKettuBreakdowns({
      useLogsForPrimary,
      windowLogs,
      modelRows,
      billing,
      seriesTotals,
      parts
    }),
    heatmap: buildHeatmapModel(activeDailyMap, window.startDay, window.endDay, now),
    timeOfDay: buildTimeOfDayModel(clockHours),
    billing,
    hasFilteredBillingOrModel
  }
}
