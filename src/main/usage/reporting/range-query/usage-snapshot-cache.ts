import { BoundedMap } from '../../../../shared/collections/bounded-map'
import type { UsageTimeWindow } from '../../../../shared/agent-usage/analytics/usage-hourly-types'
import { getUsageRangeCutoff } from './usage-calendar-range'

const MAX_SNAPSHOTS = 4
const MAX_SNAPSHOT_CHARACTERS = 512 * 1024
const MAX_TOTAL_CHARACTERS = 2 * 1024 * 1024

export function usageSnapshotKey(
  scope: 'all' | 'tavro',
  range: '24h' | '7d' | '30d' | '90d' | 'all',
  limit: number,
  window: UsageTimeWindow | undefined
): string {
  return JSON.stringify([scope, range, limit, window ?? getUsageRangeCutoff(range)])
}

export class UsageSnapshotCache<T> {
  private sessions: WeakRef<readonly unknown[]> | undefined
  private daily: WeakRef<readonly unknown[]> | undefined
  private readonly entries = new BoundedMap<string, T>({
    maxEntries: MAX_SNAPSHOTS,
    maxEntryBytes: MAX_SNAPSHOT_CHARACTERS,
    maxBytes: MAX_TOTAL_CHARACTERS,
    sizeOf: (value) => JSON.stringify(value).length
  })
  private readonly pending = new BoundedMap<string, Promise<T>>({ maxEntries: MAX_SNAPSHOTS })
  private revision = 0

  private select(state: {
    sessions: readonly unknown[]
    dailyAggregates: readonly unknown[]
  }): void {
    if (
      this.sessions?.deref() !== state.sessions ||
      this.daily?.deref() !== state.dailyAggregates
    ) {
      this.entries.clear()
      this.pending.clear()
      this.revision++
      this.sessions = new WeakRef(state.sessions)
      this.daily = new WeakRef(state.dailyAggregates)
    }
  }

  read(
    state: { sessions: readonly unknown[]; dailyAggregates: readonly unknown[] },
    key: string,
    project: () => T
  ): T {
    this.select(state)
    const cached = this.entries.get(key)
    if (cached !== undefined) {
      return cached
    }
    const result = project()
    this.entries.set(key, result)
    return result
  }

  async readAsync(
    state: { sessions: readonly unknown[]; dailyAggregates: readonly unknown[] },
    key: string,
    project: () => Promise<T>
  ): Promise<T> {
    this.select(state)
    const cached = this.entries.get(key)
    if (cached !== undefined) {
      return cached
    }
    const pending = this.pending.get(key)
    if (pending) {
      return pending
    }
    const revision = this.revision
    const operation = Promise.resolve().then(project)
    this.pending.set(key, operation)
    try {
      const result = await operation
      if (this.revision === revision) {
        this.entries.set(key, result)
      }
      return result
    } finally {
      if (this.pending.get(key) === operation) {
        this.pending.delete(key)
      }
    }
  }
}
