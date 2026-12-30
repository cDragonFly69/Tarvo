import { ipcRenderer } from 'electron'
import type {
  NetworkMonitorApi,
  NetworkMonitorLivePayload,
  NetworkMonitorSnapshot,
  PinProxyNodeRequest
} from '../../../shared/security/network-monitor-types'

export const networkMonitorApi: NetworkMonitorApi = {
  getNetworkMonitorSnapshot: () => ipcRenderer.invoke('networkMonitor:getSnapshot'),
  refreshNetworkEgress: () => ipcRenderer.invoke('networkMonitor:refreshEgress'),
  getProxyControllerState: () => ipcRenderer.invoke('networkMonitor:getProxyControllerState'),
  pinProxyNode: (request?: PinProxyNodeRequest) =>
    ipcRenderer.invoke('networkMonitor:pinProxyNode', request),
  checkNetworkLeaks: (options) => ipcRenderer.invoke('networkMonitor:checkLeaks', options),
  runNetworkDeepAudit: () => ipcRenderer.invoke('networkMonitor:runDeepAudit'),
  optimizeNetworkDeepAudit: () => ipcRenderer.invoke('networkMonitor:optimizeDeepAudit'),
  setNetworkMonitorActive: (active) => ipcRenderer.send('networkMonitor:setActive', active),
  onNetworkMonitorUpdate: (cb) => {
    const listener = (_event: unknown, snapshot: NetworkMonitorSnapshot): void => cb(snapshot)
    ipcRenderer.on('networkMonitor:update', listener)
    return () => ipcRenderer.removeListener('networkMonitor:update', listener)
  },
  onNetworkMonitorLiveEvent: (cb) => {
    const listener = (_event: unknown, payload: NetworkMonitorLivePayload): void => {
      if (payload?.event) {
        cb(payload.event)
      }
    }
    ipcRenderer.on('networkMonitor:live', listener)
    return () => ipcRenderer.removeListener('networkMonitor:live', listener)
  }
}
