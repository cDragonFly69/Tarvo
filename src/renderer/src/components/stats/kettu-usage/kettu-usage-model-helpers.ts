import { localUsageDayKey } from '../../../../../shared/agent-usage/analytics/usage-billing-time-window'
import type { UsageLogEntry } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import type {
  KettuHeatmapCell,
  KettuHeatmapModel,
  KettuTimeOfDayModel,
  KettuUsageRange
} from './kettu-usage-types'

export const DAY_MS = 86_400_000

export function startOfLocalDay(ms: number): Date {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function shiftLocalDay(date: Date, deltaDays: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + deltaDays)
}

export function parseDayKeyToLocalDate(dayKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim())
  if (!match) {
    return null
  }
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date
}

export function nonNegativeNum(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

export function extractLogEntryTokens(entry: UsageLogEntry) {
  const input = nonNegativeNum(entry.inputTokens)
  const output = nonNegativeNum(entry.outputTokens)
  const cacheRead = nonNegativeNum(entry.cachedInputTokens)
  const cacheWrite = nonNegativeNum(entry.cacheWriteTokens)
  const reported = nonNegativeNum(entry.totalTokens)
  const total = Math.max(input + output + cacheRead + cacheWrite, reported)
  return { input, output, cacheRead, cacheWrite, total }
}

export function resolveKettuWindow(
  range: KettuUsageRange,
  customStart: string,
  customEnd: string,
  earliestDayKey: string | null,
  now: number
): { startMs: number; endMs: number; startDay: string; endDay: string; dayKeys: string[] } {
  const today = startOfLocalDay(now)
  const tomorrow = shiftLocalDay(today, 1)
  let start = today
  let endExclusive = tomorrow

  if (range === 'today') {
    start = today
  } else if (range === '7d') {
    start = shiftLocalDay(today, -6)
  } else if (range === '30d') {
    start = shiftLocalDay(today, -29)
  } else if (range === '90d') {
    start = shiftLocalDay(today, -89)
  } else if (range === 'all') {
    const parsedEarliest = earliestDayKey ? parseDayKeyToLocalDate(earliestDayKey) : null
    start = parsedEarliest && parsedEarliest <= today ? parsedEarliest : shiftLocalDay(today, -29)
  } else {
    const parsedStart = parseDayKeyToLocalDate(customStart) ?? shiftLocalDay(today, -29)
    const parsedEnd = parseDayKeyToLocalDate(customEnd) ?? today
    start = parsedStart <= parsedEnd ? parsedStart : parsedEnd
    const endInclusive = parsedStart <= parsedEnd ? parsedEnd : parsedStart
    endExclusive = shiftLocalDay(endInclusive, 1)
  }

  const dayKeys: string[] = []
  let cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate())
  while (cursor.getTime() < endExclusive.getTime() && dayKeys.length < 400) {
    dayKeys.push(localUsageDayKey(cursor))
    cursor = shiftLocalDay(cursor, 1)
  }
  const endInclusiveDate = shiftLocalDay(endExclusive, -1)
  return {
    startMs: start.getTime(),
    endMs: endExclusive.getTime(),
    startDay: localUsageDayKey(start),
    endDay: localUsageDayKey(endInclusiveDate),
    dayKeys
  }
}

export function computeQuantileLevels(values: readonly number[]): (0 | 1 | 2 | 3 | 4)[] {
  const positive = values.filter((v) => v > 0).sort((a, b) => a - b)
  if (positive.length === 0) {
    return values.map(() => 0)
  }
  const q1 = positive[Math.floor(positive.length * 0.25)] ?? positive[0]!
  const q2 = positive[Math.floor(positive.length * 0.5)] ?? positive[0]!
  const q3 = positive[Math.floor(positive.length * 0.75)] ?? positive[0]!
  return values.map((v) => {
    if (v <= 0) {
      return 0
    }
    if (v <= q1) {
      return 1
    }
    if (v <= q2) {
      return 2
    }
    if (v <= q3) {
      return 3
    }
    return 4
  })
}

export function buildHeatmapModel(
  dailyMap: ReadonlyMap<string, { tokens: number; requests: number; cost: number }>,
  windowStartDay: string,
  windowEndDay: string,
  now: number
): KettuHeatmapModel {
  const today = startOfLocalDay(now)
  const todayKey = localUsageDayKey(today)
  // Align 53-week grid starting on Monday (day 1) ending at current week's Sunday.
  const todayDow = (today.getDay() + 6) % 7 // Mon=0..Sun=6
  const endOfWeek = shiftLocalDay(today, 6 - todayDow)
  const totalWeeks = 53
  const startGrid = shiftLocalDay(endOfWeek, -(totalWeeks * 7 - 1))

  const rawCells: Omit<KettuHeatmapCell, 'level'>[] = []
  let cursor = startGrid
  for (let i = 0; i < totalWeeks * 7; i++) {
    const dayKey = localUsageDayKey(cursor)
    const stats = dailyMap.get(dayKey)
    const isFuture = cursor.getTime() > today.getTime()
    rawCells.push({
      dayKey,
      dateMs: cursor.getTime(),
      tokens: isFuture ? 0 : (stats?.tokens ?? 0),
      requests: isFuture ? 0 : (stats?.requests ?? 0),
      cost: isFuture ? 0 : (stats?.cost ?? 0),
      inRange: dayKey >= windowStartDay && dayKey <= windowEndDay,
      isToday: dayKey === todayKey,
      isFuture
    })
    cursor = shiftLocalDay(cursor, 1)
  }

  const levels = computeQuantileLevels(rawCells.map((c) => c.tokens))
  const cells: KettuHeatmapCell[] = rawCells.map((cell, index) => ({
    ...cell,
    level: levels[index]!
  }))

  const elapsed = cells.filter((c) => !c.isFuture)
  const activeCells = elapsed.filter((c) => c.tokens > 0)
  const totalTokens = activeCells.reduce((sum, c) => sum + c.tokens, 0)
  const dailyAverage = activeCells.length > 0 ? totalTokens / activeCells.length : null

  let longestStreak = 0
  let longestFrom: string | null = null
  let longestTo: string | null = null
  let runLen = 0
  let runStart: string | null = null
  for (const cell of elapsed) {
    if (cell.tokens > 0) {
      if (runLen === 0) {
        runStart = cell.dayKey
      }
      runLen += 1
      if (runLen >= longestStreak) {
        longestStreak = runLen
        longestFrom = runStart
        longestTo = cell.dayKey
      }
    } else {
      runLen = 0
      runStart = null
    }
  }

  let currentStreak = 0
  for (let i = elapsed.length - 1; i >= 0; i--) {
    const cell = elapsed[i]!
    if (cell.tokens > 0) {
      currentStreak += 1
    } else if (cell.isToday) {
      continue
    } else {
      break
    }
  }

  const weekdayTotals = Array.from({ length: 7 }, () => 0)
  for (const cell of activeCells) {
    const dow = new Date(cell.dateMs).getDay()
    weekdayTotals[dow] = (weekdayTotals[dow] ?? 0) + cell.tokens
  }
  const maxWeekdayTokens = Math.max(0, ...weekdayTotals)
  const busiestWeekday =
    maxWeekdayTokens > 0 && totalTokens > 0
      ? {
          weekday: weekdayTotals.indexOf(maxWeekdayTokens),
          share: maxWeekdayTokens / totalTokens
        }
      : null

  return {
    cells,
    weeks: totalWeeks,
    activeDays: activeCells.length,
    totalDays: elapsed.length,
    dailyAverage,
    currentStreak,
    longestStreak,
    longestStreakFrom: longestFrom,
    longestStreakTo: longestTo,
    busiestWeekday,
    hasOutOfRangeData: elapsed.some((c) => c.tokens > 0 && !c.inRange)
  }
}

export function buildTimeOfDayModel(
  hours: readonly { hour: number; tokens: number; requests: number; cost: number }[]
): KettuTimeOfDayModel {
  const normalized = Array.from({ length: 24 }, (_, hour) => {
    const found = hours[hour]
    return {
      hour,
      tokens: found?.tokens ?? 0,
      requests: found?.requests ?? 0,
      cost: found?.cost ?? 0
    }
  })
  const totalTokens = normalized.reduce((sum, h) => sum + h.tokens, 0)
  const maxVal = Math.max(0, ...normalized.map((h) => h.tokens))
  const peakHour = maxVal > 0 ? normalized.findIndex((h) => h.tokens === maxVal) : null

  let busiestWindow: { startHour: number; share: number } | null = null
  if (totalTokens > 0) {
    let bestStart = 0
    let bestSum = -1
    for (let start = 0; start < 24; start++) {
      const sum =
        normalized[start]!.tokens +
        normalized[(start + 1) % 24]!.tokens +
        normalized[(start + 2) % 24]!.tokens
      if (sum > bestSum) {
        bestSum = sum
        bestStart = start
      }
    }
    if (bestSum > 0) {
      busiestWindow = { startHour: bestStart, share: bestSum / totalTokens }
    }
  }

  let quietestHour: number | null = null
  if (totalTokens > 0) {
    let minVal = Number.POSITIVE_INFINITY
    for (const entry of normalized) {
      if (entry.tokens < minVal) {
        minVal = entry.tokens
        quietestHour = entry.hour
      }
    }
  }

  return { hours: normalized, peakHour, busiestWindow, quietestHour }
}
