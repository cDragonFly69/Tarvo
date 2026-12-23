import { ipcRenderer } from 'electron'
import type {
  NetworkMonitorApi,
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
  }
}
