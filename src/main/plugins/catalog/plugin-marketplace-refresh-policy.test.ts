import { describe, expect, it, vi } from 'vitest'
import type { PluginMarketplaceSourceState } from './plugin-marketplace-projection'
import {
  isAutomaticMarketplaceRefreshDue,
  isMarketplaceSnapshotFresh,
  isWithinFreshnessWindow
} from './plugin-marketplace-refresh-policy'
import { createStaleMarketplaceRefresh } from './plugin-marketplace-stale-refresh'

function sourceState(fetchedAt: number | null): PluginMarketplaceSourceState {
  return {
    id: 'a'.repeat(32),
    source: { kind: 'git', url: 'https://git.example.com/catalog.git', ref: 'main' },
    addedAt: 1,
    marketplace:
      fetchedAt === null
        ? null
        : {
            name: 'Catalog',
            owner: 'acme',
            resolvedCommit: 'b'.repeat(40),
            fetchedAt
          },
    stale: false,
    official: false
  }
}

describe('plugin marketplace freshness policy', () => {
  it('treats future timestamps from clock rollback as stale rather than fresh', () => {
    expect(isWithinFreshnessWindow(2_000, 1_000, 10_000)).toBe(false)
    expect(isMarketplaceSnapshotFresh({ fetchedAt: 2_000 }, 1_000, 10_000)).toBe(false)
    expect(
      isAutomaticMarketplaceRefreshDue({
        snapshot: { fetchedAt: 2_000 },
        lastAttemptAt: undefined,
        now: 1_000,
        ttlMs: 10_000
      })
    ).toBe(true)
    expect(
      isAutomaticMarketplaceRefreshDue({
        snapshot: { fetchedAt: 0 },
        lastAttemptAt: 25_000,
        now: 20_000,
        ttlMs: 10_000
      })
    ).toBe(true)
    expect(
      isAutomaticMarketplaceRefreshDue({
        snapshot: null,
        lastAttemptAt: 2_000,
        now: 1_000,
        ttlMs: 10_000,
        missingRetryMs: 5_000
      })
    ).toBe(true)
  })

  it('refetches stale marketplace views when the clock moves behind snapshot or attempt time', async () => {
    const future = sourceState(2_000)
    const refreshSource = vi.fn(async () => future)
    const refresh = createStaleMarketplaceRefresh({
      listSources: async () => [future],
      refreshSource
    })
    await refresh(10_000, 1_000)
    expect(refreshSource).toHaveBeenCalledTimes(1)

    const missing = sourceState(null)
    const refreshMissing = vi.fn(async () => missing)
    const refreshStale = createStaleMarketplaceRefresh({
      listSources: async () => [missing],
      refreshSource: refreshMissing
    })
    await refreshStale(10_000, 1_000)
    expect(refreshMissing).toHaveBeenCalledTimes(1)
    await refreshStale(10_000, 500)
    expect(refreshMissing).toHaveBeenCalledTimes(2)
  })
})
