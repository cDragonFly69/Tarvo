import type { UsageHourlyPoint } from '../../../../shared/agent-usage/analytics/usage-hourly-types'

function groupByModel<T extends { model: string | null }>(values: readonly T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>()
  for (const value of values) {
    const key = value.model ?? 'unknown'
    const group = grouped.get(key)
    if (group) {
      group.push(value)
    } else {
      grouped.set(key, [value])
    }
  }
  return grouped
}

export function withUsageModelSeries<
  TRow extends { key: string },
  TAggregate extends { model: string | null },
  TEvent extends { model: string | null },
  TPoint extends { day: string }
>(
  rows: TRow[],
  dailyAggregates: TAggregate[],
  events: TEvent[],
  buildDaily: (daily: TAggregate[]) => TPoint[],
  buildHourly?: (events: TEvent[]) => UsageHourlyPoint<TPoint>[]
): (TRow & { daily: TPoint[]; hourly?: UsageHourlyPoint<TPoint>[] })[] {
  const dailyByModel = groupByModel(dailyAggregates)
  const eventsByModel = groupByModel(events)
  return rows.map((row) => ({
    ...row,
    daily: buildDaily(dailyByModel.get(row.key) ?? []),
    hourly: buildHourly?.(eventsByModel.get(row.key) ?? [])
  }))
}
