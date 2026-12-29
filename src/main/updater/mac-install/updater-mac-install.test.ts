import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { app, autoUpdater, powerMonitor } from 'electron'
import { evaluateHostInstallPreflight } from '../lifecycle/updater-install-preflight'
import { clearDownloadedArtifactVerifications } from '../lifecycle/updater-download-verify'
import { UpdaterSetup } from '../lifecycle/updater-setup'
import { MAC_DEFERRED_STAGING_TIMEOUT_MS } from '../lifecycle/updater-state'
import {
  beginMacUpdateDownload,
  isMacInstallerReady,
  registerMacUpdaterEvents
} from './updater-mac-install'

// Exercise the retained upstream staging state machine independently of Dravion's service policy.
vi.mock('../../../shared/product/tavro-publisher-services', () => ({
  TAVRO_APP_UPDATES_ENABLED: true,
  TAVRO_PUBLISHER_SERVICES_ENABLED: true,
  requireTavroPublisherService: () => {}
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.4.272' }),
    autoUpdater: new EventEmitter(),
    powerMonitor: new EventEmitter()
  }
})
vi.mock('./shipit-leftover-recovery', () => ({ prepareThisProcessShipItStaging: () => null }))
vi.mock('./macos-shipit-scheduling', () => ({ configureMacShipItScheduling: () => {} }))
vi.mock('../electron-updater-loader', () => ({ loadElectronAutoUpdater: () => jsUpdater }))
vi.mock('../releases/updater-prerelease-feed', () => ({
  fetchNewerReleaseTagsWithReadiness: async () => ({ state: 'ready', tags: [`v${version}`] })
}))
vi.mock('../releases/updater-changelog', () => ({ fetchChangelog: async () => null }))

const version = '1.4.273'
const jsUpdater = Object.assign(new EventEmitter(), {
  setFeedURL: () => {},
  checkForUpdates: async () => {
    jsUpdater.emit('checking-for-update')
    jsUpdater.emit('update-available', { version })
  },
  downloadUpdate: async () => []
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  autoUpdater.removeAllListeners()
  app.removeAllListeners()
  powerMonitor.removeAllListeners()
  jsUpdater.removeAllListeners()
  beginMacUpdateDownload()
  clearDownloadedArtifactVerifications()
})

it.runIf(process.platform === 'darwin')(
  'waits for work that started during native staging before committing an automatic install',
  () => {
    const commitStagedMacInstall = vi.fn()
    const deferStagedInstallForActivity = vi.fn(() => true)
    registerMacUpdaterEvents({
      getCurrentStatus: () => ({ state: 'downloaded', version }),
      hasInstallableDownloadedVersion: () => true,
      getPendingInstallVersion: () => version,
      getKnownReleaseUrl: () => undefined,
      performQuitAndInstall: vi.fn(),
      commitStagedMacInstall,
      finishMacStaging: () => version,
      failMacStaging: vi.fn(),
      isAwaitingMacStaging: () => true,
      shouldDeferMacQuitForInstall: () => true,
      deferStagedInstallForActivity,
      sendStatus: vi.fn()
    })

    autoUpdater.emit('update-downloaded')

    expect(deferStagedInstallForActivity).toHaveBeenCalledOnce()
    expect(commitStagedMacInstall).not.toHaveBeenCalled()
    expect(isMacInstallerReady(version)).toBe(true)

    const beforeQuit = { preventDefault: vi.fn() }
    app.emit('before-quit', beforeQuit)
    expect(beforeQuit.preventDefault).toHaveBeenCalledOnce()
  }
)

it.runIf(process.platform === 'darwin')(
  'keeps a timed-out attempt as the only owner of native staging',
  async () => {
    // Keep the unrelated nudge fetch inside its startup cooldown.
    vi.useFakeTimers({ now: 0 })
    const updater = new UpdaterSetup()
    updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })

    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(0)
    updater.downloadUpdate()
    jsUpdater.emit('update-downloaded', { version })
    await vi.advanceTimersByTimeAsync(0)
    vi.advanceTimersByTime(MAC_DEFERRED_STAGING_TIMEOUT_MS)
    expect(updater.getUpdateStatus()).toMatchObject({ state: 'error', version, retryable: false })

    updater.downloadUpdate()
    expect(updater.getUpdateStatus().state).toBe('error')
    expect(isMacInstallerReady(version)).toBe(false)

    autoUpdater.emit('update-downloaded')
    expect(updater.getUpdateStatus()).toMatchObject({
      state: 'downloaded',
      version,
      installOnQuit: true
    })

    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(0)
    updater.downloadUpdate()
    autoUpdater.emit('update-downloaded')
    expect(updater.getUpdateStatus()).toEqual({ state: 'downloading', version, percent: 0 })

    // Squirrel may finish staging before the download is verified.
    jsUpdater.emit('update-downloaded', { version })
    autoUpdater.emit('update-downloaded')
    expect(updater.getUpdateStatus().state).toBe('downloading')
    await vi.advanceTimersByTimeAsync(0)
    expect(updater.getUpdateStatus()).toMatchObject({
      state: 'downloaded',
      version,
      installOnQuit: true
    })
  }
)

it.runIf(process.platform === 'darwin').each([
  ['intact', true],
  ['tampered', false]
])(
  'neither reports nor installs an %s download that Squirrel staged before it was verified',
  async (_name, intact) => {
    const dir = mkdtempSync(join(tmpdir(), 'tavro-update-verify-'))
    const downloadedFile = join(dir, `Tavro-${version}.zip`)
    writeFileSync(downloadedFile, 'downloaded bytes')
    const sha512 = createHash('sha512')
      .update(intact ? 'downloaded bytes' : 'published bytes')
      .digest('base64')
    const updater = new UpdaterSetup()
    try {
      updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })
      updater.checkForUpdatesFromMenu()
      await vi.waitFor(() => expect(updater.getUpdateStatus().state).toBe('available'))
      updater.downloadUpdate()
      jsUpdater.emit('update-downloaded', { version, downloadedFile, sha512 })
      autoUpdater.emit('update-downloaded')

      expect(updater.getUpdateStatus().state).toBe('downloading')
      expect(isMacInstallerReady()).toBe(false)
      await expect(
        evaluateHostInstallPreflight({
          platform: 'darwin',
          installPath: process.execPath,
          version,
          pathWritable: true,
          readOnlyVolume: false
        })
      ).resolves.toMatchObject({ allowed: false, reason: 'artifact-not-verified' })

      await vi.waitFor(
        () => expect(updater.getUpdateStatus().state).not.toBe('downloading'),
        10_000
      )
      expect(updater.getUpdateStatus().state).toBe(intact ? 'downloaded' : 'error')
      autoUpdater.emit('update-downloaded')
      expect(updater.getUpdateStatus().state).toBe(intact ? 'downloaded' : 'error')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
)
