// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveDesktopWindowChromeMetrics } from './desktop-window-chrome'

const USER_AGENTS = {
  darwin:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  win32:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  linux:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
} as const

async function loadChromeFor(platform: keyof typeof USER_AGENTS) {
  vi.stubGlobal('navigator', { userAgent: USER_AGENTS[platform], maxTouchPoints: 0 })
  vi.resetModules()
  return await import('./app-window-chrome')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('platform-specific desktop window chrome', () => {
  it('enables the Windows native titlebar row and drops the old custom controls inset on win32', async () => {
    const chrome = await loadChromeFor('win32')
    expect(chrome.shortcutPlatform).toBe('win32')
    expect(chrome.hasCustomTitleBar).toBe(true)
    expect(chrome.hasWindowsNativeTitleBar).toBe(true)
    expect(chrome.WINDOW_CONTROLS_WIDTH).toBe('0px')
    expect(chrome.WINDOW_CONTROLS_HEIGHT).toBe('0px')
  })

  it('keeps macOS desktop chrome unchanged on darwin', async () => {
    const chrome = await loadChromeFor('darwin')
    expect(chrome.shortcutPlatform).toBe('darwin')
    expect(chrome.hasCustomTitleBar).toBe(false)
    expect(chrome.hasWindowsNativeTitleBar).toBe(false)
    expect(chrome.hasMacTrafficLights).toBe(true)
    expect(chrome.WINDOW_CONTROLS_WIDTH).toBe('0px')
    expect(chrome.WINDOW_CONTROLS_HEIGHT).toBe('0px')
  })

  it('keeps Linux custom window controls on linux', async () => {
    const chrome = await loadChromeFor('linux')
    expect(chrome.shortcutPlatform).toBe('linux')
    expect(chrome.hasCustomTitleBar).toBe(true)
    expect(chrome.hasWindowsNativeTitleBar).toBe(false)
    expect(chrome.WINDOW_CONTROLS_WIDTH).toBe('138px')
    expect(chrome.WINDOW_CONTROLS_HEIGHT).toBe('36px')
  })

  it('never enables Windows desktop chrome for paired web clients', () => {
    const metrics = resolveDesktopWindowChromeMetrics({ platform: 'win32', isWebClient: true })
    expect(metrics.customTitleBar).toBe(false)
    expect(metrics.windowsNativeTitleBar).toBe(false)
  })
})
