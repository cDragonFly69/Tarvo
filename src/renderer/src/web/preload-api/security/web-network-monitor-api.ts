import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot,
  ProxyControllerState
} from '../../../../../shared/security/network-monitor-types'

const EMPTY_SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: '系统直连',
  egress: null,
  totals: { blocked: 0, direct: 0 },
  agents: [],
  recentConnections: [],
  updatedAt: 0
}

const UNAVAILABLE_PROXY_CONTROLLER: ProxyControllerState = {
  available: false,
  isAutoSwitch: false,
  candidateNodes: [],
  isPinned: false
}

export function createWebNetworkMonitorApi(): NetworkMonitorApi {
  return {
    getNetworkMonitorSnapshot: async () => EMPTY_SNAPSHOT,
    refreshNetworkEgress: async () => EMPTY_SNAPSHOT,
    getProxyControllerState: async () => UNAVAILABLE_PROXY_CONTROLLER,
    pinProxyNode: async () => UNAVAILABLE_PROXY_CONTROLLER,
    setNetworkMonitorActive: () => {},
    onNetworkMonitorUpdate: () => () => {},
    onNetworkMonitorLiveEvent: () => () => {}
  }
}
