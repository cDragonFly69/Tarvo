// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LazyChunkLoadError, loadLazyWithRetry } from './lazy-with-retry'

const CHUNK_FAILURE = new TypeError(
  'Failed to fetch dynamically imported module: file:///Applications/Tavro.app/Contents/Resources/app.asar/out/renderer/assets/BotChatsPanel-old.js'
)

type WebMarkerWindow = Window & { __TAVRO_WEB_CLIENT__?: boolean }

const testWindow = window as WebMarkerWindow

function stubDesktopApi(relaunch: () => Promise<void>): {
  relaunch: ReturnType<typeof vi.fn<() => Promise<void>>>
  recordBreadcrumb: ReturnType<typeof vi.fn>
} {
  const relaunchMock = vi.fn(relaunch)
  const recordBreadcrumb = vi.fn()
  Reflect.set(window, 'api', {
    app: { relaunch: relaunchMock },
    crashReports: { recordBreadcrumb }
  })
  return { relaunch: relaunchMock, recordBreadcrumb }
}

const failingFactory = async (): Promise<{ default: () => null }> => {
  throw CHUNK_FAILURE
}

beforeEach(() => {
  window.sessionStorage.clear()
  Reflect.deleteProperty(testWindow, '__TAVRO_WEB_CLIENT__')
})

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'api')
})

describe('lazy chunk recovery', () => {
  it('restarts the packaged app instead of reloading a blank renderer after chunk load failure', async () => {
    const { relaunch, recordBreadcrumb } = stubDesktopApi(async () => {
      throw new Error('Renderer shutdown checkpoint was not completed: editor busy')
    })

    await expect(
      loadLazyWithRetry(failingFactory, { retries: 0, baseDelayMs: 0 })
    ).rejects.toBeInstanceOf(LazyChunkLoadError)

    expect(relaunch).toHaveBeenCalledTimes(1)
    expect(recordBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'lazy_chunk_reload_vetoed',
        data: expect.objectContaining({ outcome: 'checkpoint-refused' })
      })
    )
  })

  it('retries transient failures before asking the desktop bridge to relaunch', async () => {
    const { relaunch } = stubDesktopApi(async () => {
      throw new Error('Renderer shutdown checkpoint was not completed: editor busy')
    })
    const factory = vi.fn(failingFactory)

    await expect(loadLazyWithRetry(factory, { retries: 2, baseDelayMs: 0 })).rejects.toBeInstanceOf(
      LazyChunkLoadError
    )

    expect(factory).toHaveBeenCalledTimes(3)
    expect(relaunch).toHaveBeenCalledTimes(1)
  })
})
