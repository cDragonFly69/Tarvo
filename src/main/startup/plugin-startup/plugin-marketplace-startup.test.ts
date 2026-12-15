import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PluginMarketplaceService } from '../../plugins/catalog/plugin-marketplace-service'
import { createPluginMarketplaceStartup } from './plugin-marketplace-startup'
import { resetDeferredStartupRegistryForTests } from '../deferred-startup-task'
import {
  isRendererStartupHydrated,
  notifyRendererStartupHydrated,
  resetRendererStartupHydratedForTests
} from '../renderer-startup-hydration'

const roots: string[] = []

function marketplaceWithCounter() {
  const root = mkdtempSync(join(tmpdir(), 'tavro-plugin-startup-'))
  roots.push(root)
  const stats = { fetchCalls: 0 }
  const service = new PluginMarketplaceService({
    pluginsDataDir: root,
    fetcher: async () => {
      stats.fetchCalls += 1
      throw new Error('offline stub')
    }
  })
  return { service, stats }
}

beforeEach(() => {
  resetRendererStartupHydratedForTests()
  resetDeferredStartupRegistryForTests()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  resetDeferredStartupRegistryForTests()
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('plugin marketplace catalog work defers past renderer hydration', () => {
  it('does not fetch during the startup window and triggers after hydration', async () => {
    const { service, stats } = marketplaceWithCounter()
    const controller = createPluginMarketplaceStartup({
      getService: () => service,
      isEnabled: () => true,
      isOnline: () => true
    })
    controller.defer(60_000)
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(stats.fetchCalls).toBe(0)
    expect(controller.isDeferredPending()).toBe(true)
    expect(isRendererStartupHydrated()).toBe(false)
    notifyRendererStartupHydrated()
    await vi.waitFor(() => expect(stats.fetchCalls).toBeGreaterThan(0), { timeout: 5_000 })
    expect(controller.isDeferredPending()).toBe(false)
    controller.dispose()
  })

  it('triggers immediately when the user opens the marketplace before hydration and clears the deferred timer', async () => {
    const { service, stats } = marketplaceWithCounter()
    const controller = createPluginMarketplaceStartup({
      getService: () => service,
      isEnabled: () => true,
      isOnline: () => true
    })
    controller.defer(60_000)
    controller.requestOnDemand()
    expect(controller.isDeferredPending()).toBe(false)
    await vi.waitFor(() => expect(stats.fetchCalls).toBeGreaterThan(0), { timeout: 5_000 })
    const callsAfterDemand = stats.fetchCalls
    notifyRendererStartupHydrated()
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(stats.fetchCalls).toBe(callsAfterDemand)
    expect(controller.isDeferredPending()).toBe(false)
    controller.dispose()
  })

  it('uses the bounded fallback timer when no renderer hydration signal arrives', async () => {
    const { service, stats } = marketplaceWithCounter()
    const controller = createPluginMarketplaceStartup({
      getService: () => service,
      isEnabled: () => true,
      isOnline: () => true
    })
    controller.defer(10)
    await vi.waitFor(() => expect(stats.fetchCalls).toBeGreaterThan(0), { timeout: 5_000 })
    expect(isRendererStartupHydrated()).toBe(false)
    expect(controller.isDeferredPending()).toBe(false)
    controller.dispose()
  })

  it('stays idle while plugins are disabled and skips offline background seeding', async () => {
    const disabled = marketplaceWithCounter()
    const disabledController = createPluginMarketplaceStartup({
      getService: () => disabled.service,
      isEnabled: () => false,
      isOnline: () => true
    })
    disabledController.defer(10)
    notifyRendererStartupHydrated()
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(disabled.stats.fetchCalls).toBe(0)
    disabledController.dispose()

    resetRendererStartupHydratedForTests()
    resetDeferredStartupRegistryForTests()
    const offline = marketplaceWithCounter()
    const offlineController = createPluginMarketplaceStartup({
      getService: () => offline.service,
      isEnabled: () => true,
      isOnline: () => false
    })
    offlineController.defer(1_000)
    notifyRendererStartupHydrated()
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(offline.stats.fetchCalls).toBe(0)
    offlineController.dispose()
  })

  it('cancels an already-queued hydration callback on dispose before it executes', async () => {
    const { service, stats } = marketplaceWithCounter()
    const controller = createPluginMarketplaceStartup({
      getService: () => service,
      isEnabled: () => true,
      isOnline: () => true
    })
    controller.defer(60_000)
    notifyRendererStartupHydrated()
    controller.dispose()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(stats.fetchCalls).toBe(0)
  })

  it('suppresses abort warnings when a marketplace seed is cancelled on shutdown', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tavro-plugin-startup-'))
    roots.push(root)
    let started = 0
    const service = new PluginMarketplaceService({
      pluginsDataDir: root,
      fetcher: (_source, options) =>
        new Promise((_resolve, reject) => {
          started += 1
          const signal = options?.signal
          if (!signal) {
            reject(new Error('missing signal'))
            return
          }
          signal.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true }
          )
        })
    })
    const controller = createPluginMarketplaceStartup({
      getService: () => service,
      isEnabled: () => true,
      isOnline: () => true
    })
    controller.defer(60_000)
    controller.requestOnDemand()
    await vi.waitFor(() => expect(started).toBe(1), { timeout: 5_000 })
    await service.dispose()
    controller.dispose()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(console.warn).not.toHaveBeenCalled()
  })
})
