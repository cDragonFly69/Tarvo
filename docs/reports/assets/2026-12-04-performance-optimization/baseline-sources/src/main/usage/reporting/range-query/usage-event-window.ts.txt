import type {
  UsageHourlyPoint,
  UsageTimeWindow
} from '../../../../shared/agent-usage/analytics/usage-hourly-types'
const HOUR_MS = 60 * 60 * 1000
const RETAINED_HOURS = 48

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
  return sessions
    .flatMap((session) => session.usageEvents ?? [])
    .filter((event) => {
      const time = Date.parse(event.timestamp)
      return time >= start && time < end && (scope === 'all' || event.worktreeId !== null)
    })
}

export function usageHourlyPoints<
  TEvent extends { timestamp: string; day: string },
  TPoint extends { day: string }
>(
  events: readonly TEvent[],
  window: UsageTimeWindow,
  aggregate: (events: TEvent[]) => TPoint[],
  empty: Omit<TPoint, 'day'>
): UsageHourlyPoint<TPoint>[] {
  const start = Date.parse(window.sinceTime)
  const end = Date.parse(window.untilTime)
  const points = new Map(
    aggregate(
      events.map((event) => ({
        ...event,
        day: new Date(
          start + Math.floor((Date.parse(event.timestamp) - start) / HOUR_MS) * HOUR_MS
        ).toISOString()
      }))
    ).map(({ day, ...point }) => [day, point])
  )
  const result: UsageHourlyPoint<TPoint>[] = []
  for (let cursor = start; cursor < end; cursor += HOUR_MS) {
    const hour = new Date(cursor).toISOString()
    result.push({ ...(points.get(hour) ?? empty), hour })
  }
  return result
}
