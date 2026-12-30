import type {
  UsageHourlyPoint,
  UsageTimeWindow
} from '../../../../shared/agent-usage/analytics/usage-hourly-types'
const HOUR_MS = 60 * 60 * 1000
const RETAINED_HOURS = 48

export function usageHourBucket(timestamp: string, start: number): string {
  const index = Math.floor((Date.parse(timestamp) - start) / HOUR_MS)
  return new Date(start + index * HOUR_MS).toISOString()
}

export function retainUsageEvent(timestamp: string, now = Date.now()): boolean {
  const time = Date.parse(timestamp)
  return Number.isFinite(time) && time >= now - RETAINED_HOURS * HOUR_MS
}

// Adapted from T3 Code usageFormat.ts@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT, T3 Tools Inc.).
export function createUsageTimeWindow(untilTime?: string): UsageTimeWindow {
  const now = untilTime === undefined ? Date.now() : Date.parse(untilTime)
  if (!Number.isFinite(now)) {
    throw new Error('Usage window end must be a valid timestamp.')
  }
  const until = Math.floor(now / 60_000) * 60_000
  return {
    sinceTime: new Date(until - 24 * HOUR_MS).toISOString(),
    untilTime: new Date(until).toISOString()
  }
}

export function usageEventsInWindow<T extends { timestamp: string; worktreeId: string | null }>(
  sessions: readonly { usageEvents?: readonly T[] }[],
  scope: 'tavro' | 'all',
  window = createUsageTimeWindow()
): T[] {
  const start = Date.parse(window.sinceTime)
  const end = Date.parse(window.untilTime)
  const events: T[] = []
  for (const session of sessions) {
    for (const event of session.usageEvents ?? []) {
      const time = Date.parse(event.timestamp)
      if (time >= start && time < end && (scope === 'all' || event.worktreeId !== null)) {
        events.push(event)
      }
    }
  }
  return events
}

export function usageHourlyPoints<
  TEvent extends { timestamp: string; day: string },
  TPoint extends { day: string }
>(
  events: readonly TEvent[],
  window: UsageTimeWindow,
  aggregate: (events: readonly TEvent[], dayFor: (event: TEvent) => string) => TPoint[],
  empty: Omit<TPoint, 'day'>
): UsageHourlyPoint<TPoint>[] {
  const start = Date.parse(window.sinceTime)
  const end = Date.parse(window.untilTime)
  const hours: string[] = []
  for (let cursor = start; cursor < end; cursor += HOUR_MS) {
    hours.push(new Date(cursor).toISOString())
  }
  const dayFor = (event: TEvent): string => {
    return usageHourBucket(event.timestamp, start)
  }
  const points = new Map(aggregate(events, dayFor).map(({ day, ...point }) => [day, point]))
  const result: UsageHourlyPoint<TPoint>[] = []
  for (const hour of hours) {
    result.push({ ...(points.get(hour) ?? empty), hour })
  }
  return result
}
