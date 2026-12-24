import { ipcRenderer } from 'electron'
import type { ShieldApi, ShieldSnapshot } from '../../../shared/security/shield-types'

export const shieldApi: ShieldApi = {
  getShieldSnapshot: (params) => ipcRenderer.invoke('shield:getSnapshot', params),
  updateShieldSettings: (patch) => ipcRenderer.invoke('shield:updateSettings', patch),
  upsertShieldNode: (node) => ipcRenderer.invoke('shield:upsertNode', node),
  deleteShieldNode: (nodeId) => ipcRenderer.invoke('shield:deleteNode', nodeId),
  testShieldNode: (nodeId) => ipcRenderer.invoke('shield:testNode', nodeId),
  bindShieldAccount: (binding) => ipcRenderer.invoke('shield:bindAccount', binding),
  clearShieldTrustedExit: (target) => ipcRenderer.invoke('shield:clearTrustedExit', target),
  probeShieldVmRuntime: () => ipcRenderer.invoke('shield:probeVmRuntime'),
  bootstrapShieldVm: () => ipcRenderer.invoke('shield:bootstrapVm'),
  autoConfigureShieldProxy: (params) => ipcRenderer.invoke('shield:autoConfigureProxy', params),
  launchShieldVmApp: () => ipcRenderer.invoke('shield:launchVmApp'),
  setupShieldVmIsolation: (params) => ipcRenderer.invoke('shield:setupVmIsolation', params),
  getShieldVmSetupProgress: () => ipcRenderer.invoke('shield:getVmSetupProgress'),
  openShieldVmInstallPage: () => ipcRenderer.invoke('shield:openVmInstallPage'),
  probeShieldHealth: (params) => ipcRenderer.invoke('shield:probeHealth', params),
  exportRedactedShieldReport: () => ipcRenderer.invoke('shield:exportRedactedReport'),
  reclaimShieldVmMemory: () => ipcRenderer.invoke('shield:reclaimVmMemory'),
  onShieldSnapshotChange: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: ShieldSnapshot): void => {
      listener(snapshot)
    }
    ipcRenderer.on('shield:snapshotChanged', handler)
    return () => {
      ipcRenderer.removeListener('shield:snapshotChanged', handler)
    }
  }
}
