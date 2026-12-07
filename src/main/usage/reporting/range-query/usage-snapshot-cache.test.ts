import { afterEach, expect, it, vi } from 'vitest'
import { UsageSnapshotCache, usageSnapshotKey } from './usage-snapshot-cache'
import { createUsageTimeWindow } from './usage-event-window'

afterEach(() => vi.useRealTimers())

it('invalidates projections when either source revision changes and isolates store instances', () => {
  const cache = new UsageSnapshotCache<{ total: number }>()
  const state = { sessions: [2], dailyAggregates: [3] }
  const read = () =>
    cache.read(state, 'all', () => ({ total: state.sessions[0] + state.dailyAggregates[0] }))
  const first = read()
  expect(first).toEqual({ total: 5 })
  expect(read()).toBe(first)
  state.sessions = [7]
  expect(read()).toEqual({ total: 10 })
  state.dailyAggregates = [11]
  expect(read()).toEqual({ total: 18 })
  expect(
    new UsageSnapshotCache<{ total: number }>().read(state, 'all', () => ({ total: 23 }))
  ).toEqual({ total: 23 })
})

it('distinguishes attribution, range, limits, minutes and calendar rollover', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 30))
  const minute = createUsageTimeWindow()
  const key = usageSnapshotKey('all', '24h', 10, minute)
  expect(usageSnapshotKey('tavro', '24h', 10, minute)).not.toBe(key)
  expect(usageSnapshotKey('all', '24h', 20, minute)).not.toBe(key)
  const week = usageSnapshotKey('all', '7d', 10, undefined)
  const all = usageSnapshotKey('all', 'all', 10, undefined)
  vi.setSystemTime(new Date(2026, 11, 5, 0, 0, 0))
  expect(usageSnapshotKey('all', '24h', 10, createUsageTimeWindow())).not.toBe(key)
  expect(usageSnapshotKey('all', '7d', 10, undefined)).not.toBe(week)
  expect(usageSnapshotKey('all', 'all', 10, undefined)).toBe(all)
})
