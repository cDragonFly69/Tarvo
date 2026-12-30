import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { resetIpStability } from '../../muyu/environment-check/ip-stability'
import { broadcastShieldSnapshot } from '../../ipc/shield'
import { isTrustedUIRenderer } from '../../ipc/ui'
import { getShieldSettingsStore } from '../../security/shield/shield-settings-store'
import { ensureElectronProxyFromEnvironment } from '../proxy-settings'
import {
  getManagedNetwork,
  getManagedNetworkIfConfigured,
  syncMainProcessNetworkCapture
} from './network-desktop'
import { probeConfiguredProxy } from './proxy-probe-service'
import { SystemNetworkMonitor } from './system-network'
import { restoreClaudeNode } from './claude-controller'

function checkControllerInput(revision: unknown, secret: unknown): string | undefined {
  if (revision !== getManagedNetwork().settingsSnapshot().revision) {
    throw new Error('网络设置已更新，请重新打开设置。')
  }
  if (secret === undefined) {
    return undefined
  }
  if (typeof secret !== 'string' || !/^[ -~]{0,512}$/.test(secret)) {
    throw new Error('请检查代理控制密钥。')
  }
  return secret
}

function assertTrustedWindow(event: IpcMainInvokeEvent): void {
  if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Managed network is available from the main Tavro window.')
  }
}

export function registerManagedNetworkSettingsHandlers(): void {
  const system = new SystemNetworkMonitor()
  const unsubscribeGuard = getManagedNetworkIfConfigured()?.subscribeClaudeProxyGuard((state) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('settings:managed-network:claude-proxy-guard-changed', state)
      }
    }
  })
  const unsubscribeSameIp = getManagedNetworkIfConfigured()?.accountIpHistory.subscribeAlert(
    (alert) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
          win.webContents.send('settings:managed-network:claude-same-ip-switch', alert)
        }
      }
    }
  )
  app.once('will-quit', () => {
    unsubscribeGuard?.()
    unsubscribeSameIp?.()
    system.close()
  })
  ipcMain.handle('settings:managed-network:get', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().settingsSnapshot()
  })
  ipcMain.handle('settings:managed-network:save', async (event, settings: unknown) => {
    assertTrustedWindow(event)
    const status = await getManagedNetwork().saveSettings(settings)
    syncMainProcessNetworkCapture()
    void ensureElectronProxyFromEnvironment({ force: true }).catch(() => {})
    const shieldStore = getShieldSettingsStore()
    if (shieldStore) {
      void shieldStore
        .getSnapshot()
        .then((snapshot) => broadcastShieldSnapshot(snapshot))
        .catch(() => undefined)
    }
    return status
  })
  ipcMain.handle(
    'settings:managed-network:require-claude-strict-proxy',
    async (event, required: unknown) => {
      assertTrustedWindow(event)
      if (typeof required !== 'boolean') {
        throw new TypeError('Invalid Claude strict proxy choice.')
      }
      await getManagedNetwork().claudeStrictProxy.setRequired(required)
      return getManagedNetwork().settingsSnapshot()
    }
  )
  ipcMain.handle(
    'settings:managed-network:health-check',
    (event, revision?: unknown, secret?: unknown) => {
      assertTrustedWindow(event)
      return getManagedNetwork().healthCheck(
        secret ? checkControllerInput(revision, secret) : undefined
      )
    }
  )
  ipcMain.handle(
    'settings:managed-network:restore-claude-node',
    (event, revision: unknown, secret?: unknown) => {
      assertTrustedWindow(event)
      return restoreClaudeNode(
        getManagedNetwork().settingsSnapshot().settings,
        checkControllerInput(revision, secret)
      )
    }
  )
  ipcMain.handle('settings:managed-network:claude-proxy-guard', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().claudeProxyGuardState()
  })
  ipcMain.handle('settings:managed-network:claude-proxy-guard-recheck', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().recheckClaudeProxyGuard()
  })
  ipcMain.handle('settings:managed-network:claude-proxy-guard-trust-egress', async (event) => {
    assertTrustedWindow(event)
    const network = getManagedNetwork()
    const wasBlocked = network.claudeProxyGuardState().blocked
    const next = await network.trustClaudeProxyEgress()
    if (wasBlocked && !next.blocked) {
      await Promise.all([resetIpStability('default'), resetIpStability('claude-dedicated')])
    }
    return next
  })
  ipcMain.handle(
    'settings:managed-network:claude-proxy-guard-switch-system-proxy',
    async (event, suggestedUrl?: unknown) => {
      assertTrustedWindow(event)
      const url = typeof suggestedUrl === 'string' ? suggestedUrl : undefined
      const guardState = await getManagedNetwork().switchClaudeProxyToSystem(url)
      syncMainProcessNetworkCapture()
      void ensureElectronProxyFromEnvironment({ force: true }).catch(() => {})
      return guardState
    }
  )
  ipcMain.handle('settings:managed-network:claude-proxy-guard-clear-log', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().clearClaudeProxyBlockedLog()
  })
  ipcMain.handle('settings:managed-network:claude-same-ip-switch-get', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().accountIpHistory.getAlert()
  })
  ipcMain.handle('settings:managed-network:claude-same-ip-switch-dismiss', (event) => {
    assertTrustedWindow(event)
    return getManagedNetwork().accountIpHistory.dismissAlert()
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
