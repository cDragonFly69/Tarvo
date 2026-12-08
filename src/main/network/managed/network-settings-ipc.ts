import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { isTrustedUIRenderer } from '../../ipc/ui'
import { getManagedNetwork } from './network-desktop'
import { probeConfiguredProxy } from './proxy-probe-service'
import { SystemNetworkMonitor } from './system-network'

function assertTrustedWindow(event: IpcMainInvokeEvent): void {
  if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Managed network is available from the main Tavro window.')
  }
}

export function registerManagedNetworkSettingsHandlers(): void {
  const system = new SystemNetworkMonitor()
  app.once('will-quit', () => system.close())
  ipcMain.handle('settings:managed-network:get', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().settingsSnapshot()
  })
  ipcMain.handle('settings:managed-network:save', (event, settings: unknown) => {
    assertTrustedWindow(event)
    return getManagedNetwork().saveSettings(settings)
  })
  ipcMain.handle('settings:managed-network:health-check', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().healthCheck()
  })
  ipcMain.handle('settings:managed-network:probe-proxy', (event, input?: unknown) => {
    assertTrustedWindow(event)
    return probeConfiguredProxy(input)
  })
  ipcMain.handle('settings:managed-network:connections', (event, scope: unknown) => {
    assertTrustedWindow(event)
    if (scope === 'computer') {
      return system.snapshot()
    }
    if (scope === 'managed') {
      return getManagedNetwork().snapshot()
    }
    throw new Error('Unknown network connection scope.')
  })
}
