import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { isTrustedUIRenderer } from '../../ipc/ui'
import { ensureElectronProxyFromEnvironment } from '../proxy-settings'
import { getManagedNetwork, syncMainProcessNetworkCapture } from './network-desktop'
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
  ipcMain.handle('settings:managed-network:save', async (event, settings: unknown) => {
    assertTrustedWindow(event)
    const status = await getManagedNetwork().saveSettings(settings)
    syncMainProcessNetworkCapture()
    void ensureElectronProxyFromEnvironment({ force: true }).catch(() => {})
    return status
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
