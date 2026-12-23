import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../shared/security/network-monitor-types'

const EMPTY_SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: '系统直连',
  egress: null,
  totals: { blocked: 0, direct: 0 },
  agents: [],
  recentConnections: [],
  updatedAt: 0
}

export function createWebNetworkMonitorApi(): NetworkMonitorApi {
  return {
    getNetworkMonitorSnapshot: async () => EMPTY_SNAPSHOT,
    refreshNetworkEgress: async () => EMPTY_SNAPSHOT,
    setNetworkMonitorActive: () => {},
    onNetworkMonitorUpdate: () => () => {},
    onNetworkMonitorLiveEvent: () => () => {}
  }
}
