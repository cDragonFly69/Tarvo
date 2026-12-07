import { expect, it, vi } from 'vitest'
import { UpdaterSetup } from './updater-setup'
import type { UpdateStatus } from '../../../shared/updater/update-status-types'
import type { ElectronAutoUpdater } from '../electron-updater-loader'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.0.0' }),
    autoUpdater: new EventEmitter(),
    powerMonitor: new EventEmitter()
  }
})
vi.mock('../mac-install/updater-mac-install', () => ({
  beginMacUpdateDownload: () => {},
  isMacInstallRequested: () => false
}))

class RequestedInstallUpdater extends UpdaterSetup {
  installs: string[] = []
  required = false
  requiredDownloads = 0

  constructor() {
    super()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this fixture exercises only downloadUpdate and overrides native installation.
    this.autoUpdater = { downloadUpdate: async () => [] } as unknown as ElectronAutoUpdater
    this.offer('1.1.0')
  }

  offer(version: string): void {
    this.clearAvailableUpdateContext()
    this.availableVersion = version
    this.currentStatus = { state: 'available', version, changelog: null }
  }

  complete(version: string): void {
    this.downloadInFlight = false
    this.publishDownloadStatus({ state: 'downloaded', version })
  }

  protected override sendStatus(status: UpdateStatus): void {
    this.currentStatus = status
  }
  protected override holdUpdateForTeamPolicy(): boolean {
    return false
  }
  protected override deferHeadlessServeInstall(): boolean {
    return false
  }
  protected override isMacStagingDeferredToInstall(): boolean {
    return true
  }
  protected override isRequiredTeamUpdate(): boolean {
    return this.required
  }
  protected override publishRequiredDownload(): void {
    this.requiredDownloads += 1
  }
  override quitAndInstall(): void {
    if (this.currentStatus.state === 'downloaded') {
      this.installs.push(this.currentStatus.version)
    }
  }
}

it('installs only the explicitly requested download once, independently of renderer lifetime', () => {
  const updater = new RequestedInstallUpdater()
  updater.downloadUpdate(false, { installAfterDownload: true })
  expect(updater.getUpdateStatus().state).toBe('downloading')
  updater.complete('1.1.1')
  expect(updater.installs).toEqual([])
  updater.complete('1.1.0')
  updater.complete('1.1.0')
  expect(updater.installs).toEqual(['1.1.0'])

  updater.offer('1.2.0')
  updater.downloadUpdate()
  updater.complete('1.2.0')
  expect(updater.installs).toEqual(['1.1.0'])

  updater.offer('1.3.0')
  updater.downloadUpdate(false, { installAfterDownload: true })
  updater.offer('1.4.0')
  updater.complete('1.3.0')
  expect(updater.installs).toEqual(['1.1.0'])
})

it('leaves required restarts under the existing team policy', () => {
  const updater = new RequestedInstallUpdater()
  updater.required = true
  updater.downloadUpdate(false, { installAfterDownload: true })
  updater.complete('1.1.0')
  expect(updater.requiredDownloads).toBe(1)
  expect(updater.installs).toEqual([])
})
