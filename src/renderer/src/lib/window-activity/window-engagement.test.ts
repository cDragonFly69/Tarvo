// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getWindowEngaged,
  getWindowPresentationSnapshot,
  installWindowEngagement,
  subscribeWindowEngaged
} from './window-engagement'
import { installWindowVisibilityInterval } from './window-visibility-interval'
import { installWindowVisibilityTimeoutPoller } from './window-visibility-timeout-poller'

let restoreVisibility: (() => void) | null = null
let restoreApi: (() => void) | null = null
let restoreFocus: (() => void) | null = null
const ORIGINAL_VISIBILITY = document.visibilityState
const ORIGINAL_HAS_FOCUS = document.hasFocus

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

function setDocumentFocus(focused: boolean): void {
  Object.defineProperty(document, 'hasFocus', {
    configurable: true,
    writable: true,
    value: () => focused
  })
  restoreFocus = () => {
    Object.defineProperty(document, 'hasFocus', {
      configurable: true,
      writable: true,
      value: ORIGINAL_HAS_FOCUS
    })
  }
}

afterEach(() => {
  restoreVisibility?.()
  restoreVisibility = null
  restoreFocus?.()
  restoreFocus = null
  restoreApi?.()
  restoreApi = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('window engagement', () => {
  it('pauses while unfocused and marks the document inactive', async () => {
    setDocumentFocus(false)
    const dispose = installWindowEngagement()
    const listener = vi.fn()
    const unsubscribe = subscribeWindowEngaged(listener)

    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(getWindowEngaged()).toBe(false)
    expect(document.documentElement.hasAttribute('data-window-inactive')).toBe(true)
    expect(document.documentElement.hasAttribute('data-ag-cs-win-blur')).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new Event('focus'))
    expect(getWindowEngaged()).toBe(true)
    expect(document.documentElement.hasAttribute('data-window-inactive')).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-cs-win-blur')).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    dispose()
  })

  it('keeps visibility true while a visible window is unfocused', async () => {
    setDocumentFocus(false)
    const dispose = installWindowEngagement()
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(getWindowPresentationSnapshot()).toEqual({
      active: false,
      visible: true,
      engaged: false
    })

    setDocumentVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(getWindowPresentationSnapshot().visible).toBe(false)
    dispose()
  })

  it('keeps running when blur merely moves focus into an embedded iframe', async () => {
    setDocumentFocus(true)
    const dispose = installWindowEngagement()
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(getWindowEngaged()).toBe(true)
    expect(document.documentElement.hasAttribute('data-window-inactive')).toBe(false)

    setDocumentFocus(false)
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(getWindowEngaged()).toBe(false)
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

  it('does not let a late isWindowActive answer overwrite a newer activity event', async () => {
    let resolveInitial: (value: boolean) => void = () => {}
    let changed: ((active: boolean) => void) | null = null
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        ui: {
          isWindowActive: () =>
            new Promise<boolean>((resolve) => {
              resolveInitial = resolve
            }),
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
    notify(false)
    expect(getWindowEngaged()).toBe(false)
    resolveInitial(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(getWindowEngaged()).toBe(false)
    dispose()
  })
})

describe('window visibility interval', () => {
  it('pauses while unfocused and runs once on resume', async () => {
    vi.useFakeTimers()
    setDocumentFocus(false)
    const dispose = installWindowEngagement()
    const run = vi.fn()
    const stop = installWindowVisibilityInterval({ run, intervalMs: 1_000 })

    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2_000)
    expect(run).toHaveBeenCalledTimes(3)

    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    vi.advanceTimersByTime(5_000)
    expect(run).toHaveBeenCalledTimes(3)

    window.dispatchEvent(new Event('focus'))
    expect(run).toHaveBeenCalledTimes(4)
    vi.advanceTimersByTime(1_000)
    expect(run).toHaveBeenCalledTimes(5)

    stop()
    dispose()
  })

  it('keeps running while visible but unfocused when pauseWhenUnfocused is false', async () => {
    vi.useFakeTimers()
    setDocumentFocus(false)
    const dispose = installWindowEngagement()
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(getWindowEngaged()).toBe(false)

    const run = vi.fn()
    const stop = installWindowVisibilityInterval({
      run,
      intervalMs: 1_000,
      pauseWhenUnfocused: false
    })
    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2_000)
    expect(run).toHaveBeenCalledTimes(3)

    setDocumentVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(5_000)
    expect(run).toHaveBeenCalledTimes(3)

    setDocumentVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(run).toHaveBeenCalledTimes(4)
    vi.advanceTimersByTime(1_000)
    expect(run).toHaveBeenCalledTimes(5)

    stop()
    dispose()
  })

  it('pauses timeout pollers while unfocused and resumes on focus', async () => {
    vi.useFakeTimers()
    setDocumentFocus(true)
    const dispose = installWindowEngagement()
    const run = vi.fn()
    const stop = installWindowVisibilityTimeoutPoller({ run, getDelayMs: () => 1_000 })
    await Promise.resolve()
    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1_000)
    await Promise.resolve()
    expect(run).toHaveBeenCalledTimes(2)

    setDocumentFocus(false)
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(getWindowEngaged()).toBe(false)
    vi.advanceTimersByTime(5_000)
    await Promise.resolve()
    expect(run).toHaveBeenCalledTimes(2)

    setDocumentFocus(true)
    window.dispatchEvent(new Event('focus'))
    await Promise.resolve()
    expect(run).toHaveBeenCalledTimes(3)
    stop()
    dispose()
  })
})
