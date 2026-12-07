import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'

let currentVersion = '1.4.215-local.1796632074270.972794430564'

vi.mock('../../../shared/product/tavro-publisher-services', () => ({
  TAVRO_APP_UPDATES_ENABLED: true,
  TAVRO_PUBLISHER_SERVICES_ENABLED: true,
  requireTavroPublisherService: () => {}
}))

vi.mock('electron', async () => {
  const { EventEmitter: NodeEventEmitter } = await import('node:events')
  return {
    app: Object.assign(new NodeEventEmitter(), {
      isPackaged: true,
      getVersion: () => currentVersion
    }),
    autoUpdater: new NodeEventEmitter(),
    powerMonitor: new NodeEventEmitter()
  }
})

vi.mock('../mac-install/shipit-leftover-recovery', () => ({
  prepareThisProcessShipItStaging: () => null
}))
vi.mock('../mac-install/macos-shipit-scheduling', () => ({
  configureMacShipItScheduling: () => {}
}))

const jsUpdater = Object.assign(new EventEmitter(), {
  setFeedURL: vi.fn(),
  checkForUpdates: vi.fn(async () => {}),
  downloadUpdate: vi.fn(async () => [])
})

vi.mock('../electron-updater-loader', () => ({ loadElectronAutoUpdater: () => jsUpdater }))

const { fetchNewerReleaseTagsWithReadiness, fetchLatestStableReleaseTag } = vi.hoisted(() => ({
  fetchNewerReleaseTagsWithReadiness: vi.fn(),
  fetchLatestStableReleaseTag: vi.fn()
}))

import type * as UpdaterPrereleaseFeedModule from './updater-prerelease-feed'

vi.mock('./updater-prerelease-feed', async (importOriginal) => {
  const actual = await importOriginal<typeof UpdaterPrereleaseFeedModule>()
  return {
    ...actual,
    fetchNewerReleaseTagsWithReadiness: (...args: unknown[]) =>
      fetchNewerReleaseTagsWithReadiness(...args),
    fetchLatestStableReleaseTag: (...args: unknown[]) => fetchLatestStableReleaseTag(...args)
  }
})
vi.mock('./updater-changelog', () => ({ fetchChangelog: async () => null }))

import { app, autoUpdater, powerMonitor } from 'electron'
import { UpdaterSetup } from '../lifecycle/updater-setup'

describe('pinDefaultReleaseFeed check failure classification', () => {
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    autoUpdater.removeAllListeners()
    app.removeAllListeners()
    powerMonitor.removeAllListeners()
    jsUpdater.removeAllListeners()
    jsUpdater.setFeedURL.mockReset()
    jsUpdater.checkForUpdates.mockReset()
    fetchNewerReleaseTagsWithReadiness.mockReset()
    fetchLatestStableReleaseTag.mockReset()
  })

  it('maps missing platform assets on prerelease/local builds to releaseNotReady instead of updateServerUnreachable', async () => {
    vi.useFakeTimers({ now: 0 })
    currentVersion = '1.4.215-local.1796632074270.972794430564'
    fetchNewerReleaseTagsWithReadiness.mockResolvedValue({ state: 'not-ready', tags: [] })

    const updater = new UpdaterSetup()
    updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })
    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(0)

    expect(updater.getUpdateStatus()).toEqual({
      state: 'error',
      messageCode: 'releaseNotReady',
      message: expect.any(String),
      userInitiated: true
    })
  })

  it('settles as not-available when Atom proves no newer tag exists and latest lacks this platform manifest', async () => {
    vi.useFakeTimers({ now: 0 })
    currentVersion = '1.4.215'
    fetchNewerReleaseTagsWithReadiness.mockResolvedValue({ state: 'no-newer', tags: [] })
    fetchLatestStableReleaseTag.mockResolvedValue(null)

    const updater = new UpdaterSetup()
    updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })
    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(0)

    expect(updater.getUpdateStatus()).toEqual({
      state: 'not-available',
      userInitiated: true
    })
  })

  it('keeps genuine feed unavailability mapped to updateServerUnreachable', async () => {
    vi.useFakeTimers({ now: 0 })
    currentVersion = '1.4.215'
    fetchNewerReleaseTagsWithReadiness.mockResolvedValue({
      state: 'unavailable',
      unavailableReason: 'manifest',
      tags: []
    })

    const updater = new UpdaterSetup()
    updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })
    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(0)

    expect(updater.getUpdateStatus()).toEqual({
      state: 'error',
      messageCode: 'updateServerUnreachable',
      message: expect.any(String),
      userInitiated: true
    })
  })
})
