import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import {
  isProxyCliInstallAgent,
  type ProxyCliInstallSnapshot
} from '../../shared/network/proxy-cli-install'
import type { Store } from '../persistence/loading-store/store'
import { isTrustedUIRenderer } from '../ipc/ui'
import { registerManagedNetworkSettingsHandlers } from '../network/managed/network-settings-ipc'
import { ProxyCliInstallService } from './proxy-cli-install-service'

let registered = false

function assertTrustedWindow(event: IpcMainInvokeEvent): void {
  if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('CLI downloads are available from the main Tavro window.')
  }
}

export function registerNetworkAndCliInstallHandlers(store: Store): void {
  if (registered) {
    return
  }
  registered = true
  registerManagedNetworkSettingsHandlers()
  const service = new ProxyCliInstallService({
    getSettings: () => store.getSettings()
  })
  service.subscribe((snapshot: ProxyCliInstallSnapshot) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('proxy-cli-install:changed', snapshot)
      }
    }
  })
  app.once('will-quit', () => service.dispose())
  ipcMain.handle('proxy-cli-install:get-snapshot', (event) => {
    assertTrustedWindow(event)
    return service.getSnapshot()
  })
  ipcMain.handle('proxy-cli-install:install', (event, agent: unknown) => {
    assertTrustedWindow(event)
    if (!isProxyCliInstallAgent(agent)) {
      throw new Error('Unknown agent CLI.')
    }
    return service.install(agent)
  })
  ipcMain.handle('proxy-cli-install:cancel', (event, agent: unknown) => {
    assertTrustedWindow(event)
    if (!isProxyCliInstallAgent(agent)) {
      throw new Error('Unknown agent CLI.')
    }
    return service.cancel(agent)
  })
}
