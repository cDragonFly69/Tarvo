// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getWindowEngaged,
  getWindowPresentationSnapshot,
  installWindowEngagement,
  subscribeWindowEngaged
} from './window-engagement'
import { installWindowVisibilityInterval } from './window-visibility-interval'

let restoreVisibility: (() => void) | null = null
let restoreApi: (() => void) | null = null
const ORIGINAL_VISIBILITY = document.visibilityState

function setDocumentVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state
  })
  restoreVisibility = () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => ORIGINAL_VISIBILITY
    })
  }
}

afterEach(() => {
  restoreVisibility?.()
  restoreVisibility = null
  restoreApi?.()
  restoreApi = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('window engagement', () => {
  it('pauses while unfocused and marks the document inactive', () => {
    const dispose = installWindowEngagement()
    const listener = vi.fn()
    const unsubscribe = subscribeWindowEngaged(listener)

    window.dispatchEvent(new Event('blur'))
    expect(getWindowEngaged()).toBe(false)
    expect(document.documentElement.hasAttribute('data-window-inactive')).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new Event('focus'))
    expect(getWindowEngaged()).toBe(true)
    expect(document.documentElement.hasAttribute('data-window-inactive')).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    dispose()
  })

  it('treats a hidden document as inactive even when the window reports focus', () => {
    setDocumentVisibility('hidden')
    const dispose = installWindowEngagement()
    expect(getWindowEngaged()).toBe(false)
    expect(document.documentElement.hasAttribute('data-window-inactive')).toBe(true)

    setDocumentVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(getWindowEngaged()).toBe(true)
    expect(document.documentElement.hasAttribute('data-window-inactive')).toBe(false)
    dispose()
  })

  it('follows the main-reported activity channel when available', async () => {
    let changed: ((active: boolean) => void) | null = null
    let active = true
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        ui: {
          isWindowActive: async () => active,
          onWindowActiveChanged: (callback: (value: boolean) => void) => {
            changed = callback
            return () => {
              changed = null
            }
          }
        }
      }
    })
    restoreApi = () => {
      delete (window as unknown as { api?: unknown }).api
    }
    const notify = (value: boolean): void => {
      ;(changed as ((active: boolean) => void) | null)?.(value)
    }
    const dispose = installWindowEngagement()
    await Promise.resolve()
    expect({
      engaged: getWindowEngaged(),
      visibility: document.visibilityState,
      active: getWindowPresentationSnapshot()
    }).toEqual({
      engaged: true,
      visibility: 'visible',
      active: { active: true, visible: true, engaged: true }
    })

    notify(false)
    expect(getWindowEngaged()).toBe(false)

    active = true
    notify(true)
    expect(getWindowEngaged()).toBe(true)
    dispose()
  })
})

describe('window visibility interval', () => {
  it('pauses while unfocused and runs once on resume', () => {
    vi.useFakeTimers()
    const dispose = installWindowEngagement()
    const run = vi.fn()
    const stop = installWindowVisibilityInterval({ run, intervalMs: 1_000 })

    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2_000)
    expect(run).toHaveBeenCalledTimes(3)

    window.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(5_000)
    expect(run).toHaveBeenCalledTimes(3)

    window.dispatchEvent(new Event('focus'))
    expect(run).toHaveBeenCalledTimes(4)
    vi.advanceTimersByTime(1_000)
    expect(run).toHaveBeenCalledTimes(5)

    stop()
    dispose()
  })
})
