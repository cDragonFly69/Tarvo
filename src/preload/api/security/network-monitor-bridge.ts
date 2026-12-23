import { ipcRenderer } from 'electron'
import type {
  NetworkMonitorApi,
  NetworkMonitorLivePayload,
  NetworkMonitorSnapshot
} from '../../../shared/security/network-monitor-types'

export const networkMonitorApi: NetworkMonitorApi = {
  getNetworkMonitorSnapshot: () => ipcRenderer.invoke('networkMonitor:getSnapshot'),
  refreshNetworkEgress: () => ipcRenderer.invoke('networkMonitor:refreshEgress'),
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
