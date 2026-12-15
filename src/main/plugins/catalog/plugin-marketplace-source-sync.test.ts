import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { removeTempDirs } from '../../../shared/testing/remove-temp-dirs.test-support'
import type { PluginMarketplaceFetchResult } from './plugin-marketplace-fetch'
import type { PluginMarketplaceRegisteredSource } from './plugin-marketplace-store'
import { PluginMarketplaceService } from './plugin-marketplace-service'
import { PluginMarketplaceStore } from './plugin-marketplace-store'
import { PLUGIN_MARKETPLACE_REFRESH_TTL_MS } from './plugin-marketplace-refresh-policy'
import { resetDeferredStartupRegistryForTests } from '../../startup/deferred-startup-task'
import { createPluginMarketplaceStartup } from '../../startup/plugin-startup/plugin-marketplace-startup'

const roots: string[] = []

afterEach(async () => {
  resetDeferredStartupRegistryForTests()
  await removeTempDirs(roots.splice(0))
})

function emptyMarketplace(owner = 'stablyai'): PluginMarketplaceFetchResult {
  return {
    marketplaceCommit: 'a'.repeat(40),
    marketplace: { name: 'Bench Catalog', owner, plugins: [] }
  }
}

async function createStore(): Promise<{ dir: string; store: PluginMarketplaceStore }> {
  const dir = await mkdtemp(join(tmpdir(), 'tavro-marketplace-sync-'))
  roots.push(dir)
  return { dir, store: new PluginMarketplaceStore(dir) }
}

async function addSources(store: PluginMarketplaceStore, count: number): Promise<string[]> {
  const ids: string[] = []
  for (let index = 1; index <= count; index += 1) {
    const source = await store.addSource({
      kind: 'git',
      url: `https://git.example.com/catalog-${index}.git`,
      ref: 'main'
    })
    ids.push(source.id)
  }
  return ids
}

function abortingDebounce(): {
  gates: (() => void)[]
  started: string[]
  fetcher: (
    source: PluginMarketplaceRegisteredSource,
    options?: { signal?: AbortSignal }
  ) => Promise<PluginMarketplaceFetchResult>
} {
  const gates: (() => void)[] = []
  const started: string[] = []
  return {
    gates,
    started,
    fetcher: async (source) => {
      started.push(source.id)
      await new Promise<void>((resolve) => gates.push(resolve))
      return emptyMarketplace()
    }
  }
}

async function releaseNext(gates: (() => void)[]): Promise<void> {
  await vi.waitFor(() => expect(gates.length).toBeGreaterThan(0))
  gates.shift()!()
}

describe('plugin marketplace source fetch throttling', () => {
  it('serializes source Git fetches at the default concurrency of one', async () => {
    const { dir, store } = await createStore()
    await addSources(store, 3)
    const { gates, started, fetcher } = abortingDebounce()
    let active = 0
    let maxActive = 0
    const service = new PluginMarketplaceService({
      pluginsDataDir: dir,
      store,
      fetcher: async (source) => {
        active += 1
        maxActive = Math.max(maxActive, active)
        try {
          return await fetcher(source)
        } finally {
          active -= 1
        }
      }
    })
    const refresh = service.refreshAll()
    await vi.waitFor(() => expect(started).toHaveLength(1))
    expect(maxActive).toBe(1)
    for (let index = 0; index < 3; index += 1) {
      await releaseNext(gates)
    }
    const states = await refresh
    expect(started).toHaveLength(3)
    expect(maxActive).toBe(1)
    expect(states.every((state) => state.marketplace !== null)).toBe(true)
  })

  it('honors a configured maxConcurrentFetches bound above one', async () => {
    const { dir, store } = await createStore()
    await addSources(store, 4)
    const { gates, started, fetcher } = abortingDebounce()
    let active = 0
    let maxActive = 0
    const service = new PluginMarketplaceService({
      pluginsDataDir: dir,
      store,
      maxConcurrentFetches: 2,
      fetcher: async (source) => {
        active += 1
        maxActive = Math.max(maxActive, active)
        try {
          return await fetcher(source)
        } finally {
          active -= 1
        }
      }
    })
    const refresh = service.refreshAll()
    await vi.waitFor(() => expect(started).toHaveLength(2))
    expect(maxActive).toBe(2)
    for (let index = 0; index < 4; index += 1) {
      await releaseNext(gates)
    }
    await refresh
    expect(started).toHaveLength(4)
    expect(maxActive).toBe(2)
  })

  it('skips automatic refresh inside TTL and refetches once the snapshot expires', async () => {
    const { dir, store } = await createStore()
    await addSources(store, 2)
    let now = 1_000_000
    let calls = 0
    const service = new PluginMarketplaceService({
      pluginsDataDir: dir,
      store,
      now: () => now,
      fetcher: async () => {
        calls += 1
        return emptyMarketplace()
      }
    })
    await service.refreshAll({ force: false })
    expect(calls).toBe(2)
    expect((await service.listSources()).map((state) => state.marketplace?.fetchedAt)).toEqual([
      now,
      now
    ])
    now += PLUGIN_MARKETPLACE_REFRESH_TTL_MS - 1
    await service.refreshAll({ force: false })
    expect(calls).toBe(2)
    now += 2
    await service.refreshAll({ force: false })
    expect(calls).toBe(4)
  })

  it('shares concurrent on-demand refreshes and forces past a fresh TTL cache', async () => {
    const { dir, store } = await createStore()
    const ids = await addSources(store, 2)
    const { gates, started, fetcher } = abortingDebounce()
    let now = 1_000_000
    const service = new PluginMarketplaceService({
      pluginsDataDir: dir,
      store,
      now: () => now,
      fetcher
    })
    const warm = service.refreshAll({ force: false })
    await releaseNext(gates)
    await releaseNext(gates)
    await warm
    expect(started).toHaveLength(2)
    started.length = 0

    now += 1_000
    const first = service.refreshSource(ids[0]!)
    const second = service.refreshSource(ids[0]!)
    expect(first).toBe(second)
    await vi.waitFor(() => expect(started).toHaveLength(1))
    await releaseNext(gates)
    await Promise.all([first, second])
    expect(started).toHaveLength(1)
    expect(
      (await service.listSources()).find((state) => state.id === ids[0])?.marketplace?.fetchedAt
    ).toBe(now)

    started.length = 0
    const all = Promise.all([service.refreshAll(), service.refreshAll(), service.refreshAll()])
    await releaseNext(gates)
    await releaseNext(gates)
    const results = await all
    expect(started).toHaveLength(2)
    expect(results.every((states) => states.length === 2)).toBe(true)
  })

  it('keeps persisted snapshots fresh across restarts until TTL expires', async () => {
    const { dir, store } = await createStore()
    let now = 5_000_000
    let calls = 0
    const fetcher = async (): Promise<PluginMarketplaceFetchResult> => {
      calls += 1
      return emptyMarketplace()
    }
    const runStartup = async (): Promise<void> => {
      resetDeferredStartupRegistryForTests()
      const service = new PluginMarketplaceService({
        pluginsDataDir: dir,
        store,
        now: () => now,
        fetcher
      })
      const controller = createPluginMarketplaceStartup({
        getService: () => service,
        isEnabled: () => true,
        isOnline: () => true
      })
      controller.defer(60_000)
      controller.requestOnDemand()
      await vi.waitFor(
        async () => {
          const states = await service.listSources()
          expect(states.filter((state) => state.marketplace !== null)).toHaveLength(2)
        },
        { timeout: 5_000 }
      )
      controller.dispose()
    }
    await runStartup()
    expect(calls).toBe(2)
    now += PLUGIN_MARKETPLACE_REFRESH_TTL_MS - 1
    await runStartup()
    expect(calls).toBe(2)
    now += 2
    await runStartup()
    await vi.waitFor(() => expect(calls).toBe(4), { timeout: 5_000 })
  })

  it('cancels queued fetches and aborts the running fetch on dispose', async () => {
    const { dir, store } = await createStore()
    await addSources(store, 3)
    const started: string[] = []
    const signals: AbortSignal[] = []
    const service = new PluginMarketplaceService({
      pluginsDataDir: dir,
      store,
      fetcher: (source, options) =>
        new Promise((_resolve, reject) => {
          started.push(source.id)
          const signal = options?.signal
          if (!signal) {
            reject(new Error('marketplace fetch requires a cancellation signal'))
            return
          }
          signals.push(signal)
          signal.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true }
          )
        })
    })
    const refresh = service.refreshAll()
    refresh.catch(() => undefined)
    await vi.waitFor(() => expect(started).toHaveLength(1))
    expect(signals[0]?.aborted).toBe(false)
    const disposing = service.dispose()
    await expect(refresh).rejects.toMatchObject({ name: 'AbortError' })
    await disposing
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(signals[0]?.aborted).toBe(true)
    expect(started).toHaveLength(1)
    await expect(service.refreshSource('0'.repeat(32))).rejects.toMatchObject({
      name: 'AbortError'
    })
    await expect(
      service.addSource({
        kind: 'git',
        url: 'https://git.example.com/after-dispose.git',
        ref: 'main'
      })
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})
