import { describe, expect, it, vi } from 'vitest'
import {
  TAVRO_APP_UPDATES_ENABLED,
  TAVRO_PUBLISHER_SERVICES_ENABLED,
  requireTavroPublisherService
} from '../../../shared/product/tavro-publisher-services'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.4.215' }),
    autoUpdater: new EventEmitter(),
    powerMonitor: new EventEmitter()
  }
})

describe('tavro updater policy', () => {
  it('enables Tarvo GitHub app updates while keeping publisher telemetry and feedback disabled', () => {
    expect(TAVRO_APP_UPDATES_ENABLED).toBe(true)
    expect(TAVRO_PUBLISHER_SERVICES_ENABLED).toBe(false)
    expect(() => requireTavroPublisherService('updates')).not.toThrow()
    expect(() => requireTavroPublisherService('feedback')).toThrow(
      'Publisher feedback service is disabled in Tavro.'
    )
    expect(() => requireTavroPublisherService('diagnostics')).toThrow(
      'Publisher diagnostics service is disabled in Tavro.'
    )
  })

  it('blocks release checks and installation when TAVRO_APP_UPDATES_ENABLED is false', async () => {
    vi.resetModules()
    vi.doMock('../../../shared/product/tavro-publisher-services', () => ({
      TAVRO_PUBLISHER_SERVICES_ENABLED: false,
      TAVRO_APP_UPDATES_ENABLED: false,
      requireTavroPublisherService: (service: string) => {
        throw new Error(`Publisher ${service} service is disabled in Tavro.`)
      }
    }))
    vi.doMock('../electron-updater-loader', () => ({
      loadElectronAutoUpdater: () => {
        throw new Error('Publisher updater must not load')
      }
    }))

    const { UpdaterSetup } = await import('./updater-setup')
    const updater = new UpdaterSetup()
    updater.setupAutoUpdater(null)
    updater.checkForUpdates()
    updater.applyAutomaticUpdatesSetting()
    expect(updater.getUpdateStatus()).toEqual({ state: 'idle' })
    expect(updater.getRemoteServerUpdateSupport().automatic).toBe(false)
    expect(() => updater.checkForUpdatesFromMenu()).toThrow(
      'Publisher updates service is disabled in Tavro.'
    )
    expect(() => updater.downloadUpdate()).toThrow(
      'Publisher updates service is disabled in Tavro.'
    )
    expect(() => updater.quitAndInstall()).toThrow(
      'Publisher updates service is disabled in Tavro.'
    )
    await expect(updater.listAvailableReleaseBuilds('stable')).rejects.toThrow(
      'Publisher updates service is disabled in Tavro.'
    )
  })
})
