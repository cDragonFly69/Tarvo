export type NetworkMonitorAgentId =
  | 'claude'
  | 'codex'
  | 'antigravity'
  | 'grok'
  | 'cursor'
  | 'deepseek'
  | 'other'

export type NetworkEgressGrade = 'A' | 'B' | 'C' | 'D'

export type NetworkExitKind = 'native-residential' | 'dual-isp' | 'datacenter' | 'unknown'

export type NetworkEgress = {
  ip: string
  countryName: string
  countryCode: string
  ipTypeLabel: string
  grade: NetworkEgressGrade
}

export type NetworkAgentMetrics = {
  agent: NetworkMonitorAgentId
  bytesTotal: number
  blockedCount: number
  directCount: number
  healthSegments: number
}

export type NetworkConnectionStatus = 'proxied' | 'direct' | 'blocked'

export type NetworkRecentConnection = {
  domain: string
  agent: NetworkMonitorAgentId
  routeType: NetworkConnectionStatus
  countryCode: string
  count: number
  lastSeenAt: number
  /** Cumulative bytes actually observed for this connection; 0 when none were recorded yet. */
  bytesTotal?: number
}

export type NetworkMonitorSnapshot = {
  proxyClientName: string
  egress: NetworkEgress | null
  totals: { blocked: number; direct: number }
  agents: NetworkAgentMetrics[]
  recentConnections: NetworkRecentConnection[]
  updatedAt: number
}

export type NetworkTrafficEvent = {
  agent: string
  domain: string
  routeType: NetworkConnectionStatus
  bytes?: number
  countryCode?: string
  at?: number
  incrementConnection?: boolean
}

export type NetworkMonitorLiveEvent = {
  id: string
  agent: string
  domain: string
  routeType: NetworkConnectionStatus
  bytes: number
  countryCode?: string
  at: number
}

export type NetworkMonitorLivePayload = { event: NetworkMonitorLiveEvent }

export type NetworkMonitorApi = {
  getNetworkMonitorSnapshot: () => Promise<NetworkMonitorSnapshot>
  refreshNetworkEgress: () => Promise<NetworkMonitorSnapshot>
  setNetworkMonitorActive: (active: boolean) => void
  onNetworkMonitorUpdate: (cb: (snapshot: NetworkMonitorSnapshot) => void) => () => void
  onNetworkMonitorLiveEvent?: (cb: (event: NetworkMonitorLiveEvent) => void) => () => void
}
