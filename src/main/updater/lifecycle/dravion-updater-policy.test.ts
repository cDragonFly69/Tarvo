import { expect, it, vi } from 'vitest'
import { UpdaterSetup } from './updater-setup'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.4.214' }),
    autoUpdater: new EventEmitter(),
    powerMonitor: new EventEmitter()
  }
})
vi.mock('../electron-updater-loader', () => ({
  loadElectronAutoUpdater: () => {
    throw new Error('Publisher updater must not load')
  }
}))

it('blocks publisher release checks and installation in packaged Tavro', async () => {
  const updater = new UpdaterSetup()
  updater.setupAutoUpdater(null)
  updater.checkForUpdates()
  updater.applyAutomaticUpdatesSetting()
  expect(updater.getUpdateStatus()).toEqual({ state: 'idle' })
  expect(updater.getRemoteServerUpdateSupport().automatic).toBe(false)
  expect(() => updater.checkForUpdatesFromMenu()).toThrow(
    'Publisher updates service is disabled in Tavro.'
  )
  expect(() => updater.downloadUpdate()).toThrow('Publisher updates service is disabled in Tavro.')
  expect(() => updater.quitAndInstall()).toThrow('Publisher updates service is disabled in Tavro.')
  await expect(updater.listAvailableReleaseBuilds('stable')).rejects.toThrow(
    'Publisher updates service is disabled in Tavro.'
  )
})
