import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { NetworkSettingsStore } from '../network/managed/network-settings-store'
import { initializeReadyNetwork } from './main-process-ready-network'

const desktop = vi.hoisted(() => ({ getManagedNetwork: vi.fn() }))

vi.mock('electron', () => ({ app: { on: vi.fn() }, session: { defaultSession: {} } }))
vi.mock('../network/proxy-settings', () => ({ applyElectronProxySettings: vi.fn() }))
vi.mock('../network/electron-proxy-request-guard', () => ({
  installElectronProxyRequestGuard: vi.fn()
}))
vi.mock('../network/electron-proxy-credentials', () => ({ handleElectronProxyLogin: vi.fn() }))
vi.mock('../browser/guest-lifecycle/prompts/browser-http-auth-prompt', () => ({
  handleBrowserGuestLogin: vi.fn()
}))
vi.mock('../network/managed/network-desktop', () => desktop)

const retainedUrl = 'http://127.0.0.1:7890'

it.each([
  ['inherit', ''],
  ['inherit', retainedUrl],
  ['direct', ''],
  ['direct', retainedUrl],
  ['auto', ''],
  ['proxy', retainedUrl]
] as const)('preserves the saved Claude mode %s with URL %s across startup', async (mode, url) => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-startup-'))
  try {
    const path = join(directory, 'managed-network-settings.json')
    const previous = new NetworkSettingsStore(path)
    const snapshot = previous.snapshot()
    expect(snapshot.settings.claudeProxy.mode).toBe('auto')
    const saved = await previous.save({
      ...snapshot,
      settings: { ...snapshot.settings, claudeProxy: { mode, url } }
    })
    const startup = new NetworkSettingsStore(path)
    startup.loadBeforeReady()
    desktop.getManagedNetwork.mockReturnValue({
      settingsSnapshot: startup.snapshot.bind(startup),
      saveSettings: startup.save.bind(startup),
      get claudeProxyMode() {
        return startup.snapshot().settings.claudeProxy.mode
      },
      protectionActive: false,
      start: vi.fn()
    })

    await initializeReadyNetwork()

    const next = new NetworkSettingsStore(path)
    next.loadBeforeReady()
    expect(next.snapshot()).toEqual(saved)
  } finally {
    await rm(directory, { force: true, recursive: true })
  }
})
