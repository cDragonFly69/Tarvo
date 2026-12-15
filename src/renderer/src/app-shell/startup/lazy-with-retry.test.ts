// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TAVRO_RENDERER_UNLOAD_PREVENTED_EVENT } from '../../../../shared/app-lifecycle/shutdown/renderer-shutdown-events'
import { TAVRO_APP_RESTART_ABORTED_EVENT } from '../../../../shared/updater/updater-renderer-events'
import {
  LAZY_CHUNK_RELAUNCH_COOLDOWN_MS,
  LAZY_CHUNK_RELAUNCH_GUARD_KEY,
  requestLazyChunkRecoveryRestart
} from './lazy-chunk-recovery-reload'

const CHUNK_FAILURE = new TypeError(
  'Failed to fetch dynamically imported module: file:///Applications/Tavro.app/Contents/Resources/app.asar/out/renderer/assets/BotChatsPanel-old.js'
)

type WebMarkerWindow = Window & { __TAVRO_WEB_CLIENT__?: boolean }

const testWindow = window as WebMarkerWindow

type RelaunchMock = ReturnType<typeof vi.fn<() => Promise<void>>>

function stubDesktopApi(relaunch: () => Promise<void>): {
  relaunch: RelaunchMock
  recordBreadcrumb: ReturnType<typeof vi.fn>
} {
  const relaunchMock = vi.fn(relaunch)
  const recordBreadcrumb = vi.fn()
  Reflect.set(window, 'api', {
    app: {
      relaunch: relaunchMock,
      awaitBeforeUnloadCheckpoint: async () => {}
    },
    crashReports: { recordBreadcrumb }
  })
  return { relaunch: relaunchMock, recordBreadcrumb }
}

function stubReloadFallbackApi(relaunch?: () => Promise<void>): {
  relaunch?: RelaunchMock
  recordBreadcrumb: ReturnType<typeof vi.fn>
} {
  const recordBreadcrumb = vi.fn()
  const relaunchMock = relaunch ? vi.fn(relaunch) : undefined
  Reflect.set(window, 'api', {
    app: {
      ...(relaunchMock ? { relaunch: relaunchMock } : {}),
      awaitBeforeUnloadCheckpoint: async () => {}
    },
    crashReports: { recordBreadcrumb }
  })
  return { relaunch: relaunchMock, recordBreadcrumb }
}

const failingFactory = async (): Promise<{ default: () => null }> => {
  throw CHUNK_FAILURE
}

async function freshLazyWithRetry() {
  vi.resetModules()
  return await import('./lazy-with-retry')
}

function expectVetoedOutcome(recordBreadcrumb: ReturnType<typeof vi.fn>, outcome: string): void {
  expect(recordBreadcrumb).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'lazy_chunk_reload_vetoed',
      data: expect.objectContaining({ outcome })
    })
  )
}

async function expectReloadFallback(relaunch: RelaunchMock | undefined): Promise<void> {
  const fresh = await freshLazyWithRetry()
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined)
  const pending = fresh.loadLazyWithRetry(failingFactory, { retries: 0, baseDelayMs: 0 })
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  window.dispatchEvent(new Event(TAVRO_RENDERER_UNLOAD_PREVENTED_EVENT))
  await expect(pending).rejects.toBeInstanceOf(fresh.LazyChunkLoadError)
  expect(relaunch?.mock.calls.length ?? 0).toBe(0)
}

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  Reflect.deleteProperty(testWindow, '__TAVRO_WEB_CLIENT__')
  Reflect.deleteProperty(window, 'api')
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  Reflect.deleteProperty(testWindow, '__TAVRO_WEB_CLIENT__')
  Reflect.deleteProperty(window, 'api')
})

describe('lazy chunk recovery', () => {
  it('restarts the packaged app instead of reloading a blank renderer after chunk load failure', async () => {
    const fresh = await freshLazyWithRetry()
    const { relaunch, recordBreadcrumb } = stubDesktopApi(async () => {
      throw new Error('Renderer shutdown checkpoint was not completed: editor busy')
    })

    await expect(
      fresh.loadLazyWithRetry(failingFactory, { retries: 0, baseDelayMs: 0 })
    ).rejects.toBeInstanceOf(fresh.LazyChunkLoadError)

    expect(relaunch).toHaveBeenCalledTimes(1)
    expectVetoedOutcome(recordBreadcrumb, 'checkpoint-refused')
    expect(window.localStorage.getItem(LAZY_CHUNK_RELAUNCH_GUARD_KEY)).toBeNull()
  })

  it('retries transient failures before asking the desktop bridge to relaunch', async () => {
    const fresh = await freshLazyWithRetry()
    const { relaunch } = stubDesktopApi(async () => {
      throw new Error('Renderer shutdown checkpoint was not completed: editor busy')
    })
    const factory = vi.fn(failingFactory)

    await expect(
      fresh.loadLazyWithRetry(factory, { retries: 2, baseDelayMs: 0 })
    ).rejects.toBeInstanceOf(fresh.LazyChunkLoadError)

    expect(factory).toHaveBeenCalledTimes(3)
    expect(relaunch).toHaveBeenCalledTimes(1)
  })

  it('refuses another relaunch inside the cross-process cooldown window', async () => {
    const fresh = await freshLazyWithRetry()
    const { relaunch, recordBreadcrumb } = stubDesktopApi(async () => undefined)
    window.localStorage.setItem(LAZY_CHUNK_RELAUNCH_GUARD_KEY, String(Date.now() - 1_000))

    await expect(
      fresh.loadLazyWithRetry(failingFactory, { retries: 0, baseDelayMs: 0 })
    ).rejects.toBeInstanceOf(fresh.LazyChunkLoadError)

    expect(relaunch).not.toHaveBeenCalled()
    expectVetoedOutcome(recordBreadcrumb, 'request-failed')
  })

  it('refuses relaunch when the stored timestamp is in the future (clock rollback)', async () => {
    const fresh = await freshLazyWithRetry()
    const { relaunch, recordBreadcrumb } = stubDesktopApi(async () => undefined)
    window.localStorage.setItem(LAZY_CHUNK_RELAUNCH_GUARD_KEY, String(Date.now() + 60_000))

    await expect(
      fresh.loadLazyWithRetry(failingFactory, { retries: 0, baseDelayMs: 0 })
    ).rejects.toBeInstanceOf(fresh.LazyChunkLoadError)

    expect(relaunch).not.toHaveBeenCalled()
    expectVetoedOutcome(recordBreadcrumb, 'request-failed')
  })

  it('allows relaunch after the cooldown window expires', async () => {
    const fresh = await freshLazyWithRetry()
    const { relaunch, recordBreadcrumb } = stubDesktopApi(async () => {
      throw new Error('IPC disconnected')
    })
    window.localStorage.setItem(
      LAZY_CHUNK_RELAUNCH_GUARD_KEY,
      String(Date.now() - LAZY_CHUNK_RELAUNCH_COOLDOWN_MS - 1_000)
    )

    await expect(
      fresh.loadLazyWithRetry(failingFactory, { retries: 0, baseDelayMs: 0 })
    ).rejects.toBeInstanceOf(fresh.LazyChunkLoadError)

    expect(relaunch).toHaveBeenCalledTimes(1)
    expectVetoedOutcome(recordBreadcrumb, 'request-failed')
  })

  it('refuses automatic relaunch when localStorage cannot be read or written', async () => {
    const relaunch = vi.fn(async () => undefined)
    const makeWindow = (localStorage: Partial<Storage>): Window =>
      ({
        __TAVRO_WEB_CLIENT__: false,
        api: { app: { relaunch } },
        localStorage
      }) as unknown as Window

    const readFailure = makeWindow({
      getItem: () => {
        throw new Error('storage blocked')
      }
    })
    await expect(requestLazyChunkRecoveryRestart(readFailure, async () => {})).resolves.toBe(
      'request-failed'
    )

    const writeFailure = makeWindow({
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded')
      }
    })
    await expect(requestLazyChunkRecoveryRestart(writeFailure, async () => {})).resolves.toBe(
      'request-failed'
    )

    expect(relaunch).not.toHaveBeenCalled()
  })

  it('reports request-failed when the desktop relaunch rejects for a non-checkpoint reason', async () => {
    const fresh = await freshLazyWithRetry()
    const { relaunch, recordBreadcrumb } = stubDesktopApi(async () => {
      throw new Error('IPC disconnected')
    })

    await expect(
      fresh.loadLazyWithRetry(failingFactory, { retries: 0, baseDelayMs: 0 })
    ).rejects.toBeInstanceOf(fresh.LazyChunkLoadError)

    expect(relaunch).toHaveBeenCalledTimes(1)
    expectVetoedOutcome(recordBreadcrumb, 'request-failed')
    expect(window.localStorage.getItem(LAZY_CHUNK_RELAUNCH_GUARD_KEY)).toBeNull()
  })

  it('clears the restart latch when a requested relaunch never lands', async () => {
    vi.useFakeTimers()
    const { relaunch } = stubDesktopApi(async () => undefined)
    const aborted = vi.fn()
    window.addEventListener(TAVRO_APP_RESTART_ABORTED_EVENT, aborted)
    const pending = requestLazyChunkRecoveryRestart(window, async () => {})
    await vi.waitFor(() => expect(relaunch).toHaveBeenCalledTimes(1))
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(pending).resolves.toBe('never-landed')
    expect(aborted).toHaveBeenCalledTimes(1)
    window.removeEventListener(TAVRO_APP_RESTART_ABORTED_EVENT, aborted)
  })

  it('falls back to the renderer reload path in the web client', async () => {
    Reflect.set(testWindow, '__TAVRO_WEB_CLIENT__', true)
    const { relaunch, recordBreadcrumb } = stubReloadFallbackApi(async () => undefined)
    await expectReloadFallback(relaunch)
    expectVetoedOutcome(recordBreadcrumb, 'unload-vetoed')
  })

  it('falls back to the renderer reload path without a desktop relaunch bridge', async () => {
    const { relaunch, recordBreadcrumb } = stubReloadFallbackApi()
    await expectReloadFallback(relaunch)
    expectVetoedOutcome(recordBreadcrumb, 'unload-vetoed')
  })
})
