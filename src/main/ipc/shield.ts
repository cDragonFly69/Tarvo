import { app, ipcMain, shell } from 'electron'
import { autoConfigureShieldProxy, launchLocalVmApp } from '../security/shield/shield-auto-detect'
import {
  getShieldVmSetupProgress,
  setupShieldVmIsolation
} from '../security/shield/vm/shield-vm-app-launch'
import {
  probeShieldVmRuntime,
  bootstrapShieldVm
} from '../security/shield/vm/shield-vm-runtime-probe'
import type {
  ShieldAccountBinding,
  ShieldAccountTarget,
  ShieldProxyNode,
  ShieldSettings
} from '../../shared/security/shield-types'
import {
  configureShieldSettingsStore,
  getShieldSettingsStore
} from '../security/shield/shield-settings-store'

function resolveStore(userDataDir?: string) {
  return (
    getShieldSettingsStore() ?? configureShieldSettingsStore(userDataDir ?? app.getPath('userData'))
  )
}

export function registerShieldHandlers(userDataDir?: string): void {
  const store = resolveStore(userDataDir)
  ipcMain.handle('shield:probeVmRuntime', () => probeShieldVmRuntime())
  ipcMain.handle('shield:bootstrapVm', () => bootstrapShieldVm())
  ipcMain.handle(
    'shield:autoConfigureProxy',
    (_event, params?: { agent?: string; accountKey?: string }) =>
      autoConfigureShieldProxy(store, params)
  )
  ipcMain.handle('shield:launchVmApp', () => launchLocalVmApp())
  ipcMain.handle(
    'shield:setupVmIsolation',
    (_event, params?: { agent?: string; accountKey?: string }) =>
      setupShieldVmIsolation(store, params)
  )
  ipcMain.handle('shield:getVmSetupProgress', () => getShieldVmSetupProgress())
  ipcMain.handle('shield:openVmInstallPage', async () => {
    const url = 'https://orbstack.dev/download'
    await shell.openExternal(url)
    return { ok: true, url }
  })

  ipcMain.handle('shield:getSnapshot', (_event, params?: { agent?: string; accountKey?: string }) =>
    store.getSnapshot(params)
  )
  ipcMain.handle('shield:updateSettings', (_event, patch: Partial<ShieldSettings>) =>
    store.updateSettings(patch)
  )
  ipcMain.handle('shield:upsertNode', (_event, node: ShieldProxyNode) => store.upsertNode(node))
  ipcMain.handle('shield:deleteNode', (_event, nodeId: string) => store.deleteNode(nodeId))
  ipcMain.handle('shield:testNode', (_event, nodeId: string) => store.testNode(nodeId))
  ipcMain.handle('shield:bindAccount', (_event, binding: ShieldAccountBinding) =>
    store.bindAccount(binding)
  )
  ipcMain.handle('shield:clearTrustedExit', (_event, target: ShieldAccountTarget) =>
    store.clearTrustedExit(target)
  )
  ipcMain.handle(
    'shield:probeHealth',
    (_event, params?: { agent?: string; accountKey?: string; forceRefresh?: boolean }) =>
      store.probeHealth(params)
  )
  ipcMain.handle('shield:exportRedactedReport', () => store.exportRedactedReport())
}
