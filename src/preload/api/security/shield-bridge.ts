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
  autoConfigureShieldProxy: (params) => ipcRenderer.invoke('shield:autoConfigureProxy', params),
  probeShieldHealth: (params) => ipcRenderer.invoke('shield:probeHealth', params),
  exportRedactedShieldReport: () => ipcRenderer.invoke('shield:exportRedactedReport'),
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
