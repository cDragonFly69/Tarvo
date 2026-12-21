import type { UsageBillingBreakdownFilter, UsageBillingTimeWindow } from './usage-billing-types'

const MAX_CUSTOM_DAYS = 3660

function localDayStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addLocalDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

export function localUsageDayKeyForTime(time: number): string {
  return localUsageDayKey(new Date(time))
}

export function localUsageDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function parseLocalDayKey(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }
  const [year, month, day] = value.split('-').map(Number)
  if (year === undefined || month === undefined || day === undefined) {
    return null
  }
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null
}

function buildLocalDays(start: Date, end: Date): string[] {
  const days: string[] = []
  for (
    let cursor = localDayStart(start);
    cursor.getTime() <= end.getTime() && days.length < MAX_CUSTOM_DAYS;
    cursor = addLocalDays(cursor, 1)
  ) {
    days.push(localUsageDayKey(cursor))
  }
  return days
}

export function resolveUsageBillingTimeWindow(
  filter: Pick<UsageBillingBreakdownFilter, 'range' | 'customStart' | 'customEnd' | 'now'>,
  now = filter.now ?? Date.now()
): UsageBillingTimeWindow {
  const current = new Date(now)
  const today = localDayStart(current)
  let start = today
  let endExclusive = addLocalDays(today, 1)
  if (filter.range === '7d') {
    start = addLocalDays(today, -6)
  } else if (filter.range === 'month') {
    start = new Date(today.getFullYear(), today.getMonth(), 1)
  } else if (filter.range === 'custom') {
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
    let startDay =
      parseLocalDayKey(filter.customStart) ?? parseLocalDayKey(filter.customEnd) ?? monthStart
    let endDay = parseLocalDayKey(filter.customEnd) ?? parseLocalDayKey(filter.customStart) ?? today
    if (startDay.getTime() > endDay.getTime()) {
      ;[startDay, endDay] = [endDay, startDay]
    }
    start = startDay
    endExclusive = addLocalDays(endDay, 1)
  }
  const endDay = addLocalDays(endExclusive, -1)
  return {
    startMs: start.getTime(),
    endMs: endExclusive.getTime(),
    startDay: localUsageDayKey(start),
    endDay: localUsageDayKey(endDay),
    days: buildLocalDays(start, endDay)
  }
}
