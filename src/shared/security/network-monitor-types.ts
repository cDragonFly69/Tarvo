export type NetworkMonitorAgentId =
  | 'tavro'
  | 'claude'
  | 'codex'
  | 'grok'
  | 'antigravity'
  | 'deepseek'
  | 'zcode'
  | 'cursor'
  | 'other'

export type NetworkEgressGrade = 'A' | 'B' | 'C' | 'D'

export type NetworkEgressStatus = 'normal' | 'region-changed' | 'direct' | 'offline'

export type NetworkRouteMode = 'self-ip' | 'proxied' | 'direct' | 'idle'

export type NetworkExitKind = 'native-residential' | 'dual-isp' | 'datacenter' | 'unknown'

export type NetworkEgress = {
  ip: string
  countryName: string
  countryCode: string
  ipTypeLabel: string
  grade: NetworkEgressGrade
  /** City name reported by exit geolocation, e.g. "Los Angeles". */
  city?: string
  /** Region/state name reported by exit geolocation, e.g. "California". */
  region?: string
  /** Organization / ASN owner reported by exit geolocation. */
  org?: string
  /** ISP name reported by exit geolocation. */
  isp?: string
  /** Autonomous System number/label, e.g. "AS29119". */
  asn?: string
  /** Round-trip latency in ms measured by the exit probe. */
  probeLatencyMs?: number
  /** How the current exit compares with the last stable region. */
  status?: NetworkEgressStatus
  /** Epoch ms when the current exit IP was first observed. */
  ipStableSince?: number
}

export type NetworkAgentMetrics = {
  agent: NetworkMonitorAgentId
  bytesTotal: number
  blockedCount: number
  directCount: number
  healthSegments: number
  /** Latest measured connect or probe latency. Null when this row has not been online. */
  latencyMs?: number | null
  /** Twelve sliding buckets, each 0..1, oldest first. */
  activityBuckets?: readonly number[]
  routeMode?: NetworkRouteMode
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
  /** Process or agent that opened the connection, when one was observed. */
  sourceLabel?: string
  /** Latest measured latency for this domain. Null when none was observed. */
  latencyMs?: number | null
  /** Twelve sliding buckets, each 0..1, oldest first. */
  activityBuckets?: readonly number[]
  /** Domestic mirrors and other hosts that are expected to skip the proxy. */
  isNaturallyDirect?: boolean
  /** Original subdomains merged into this root domain row, when grouped. */
  subdomains?: string[]
}

export type NetworkMonitorSnapshot = {
  proxyClientName: string
  egress: NetworkEgress | null
  totals: { blocked: number; direct: number }
  agents: NetworkAgentMetrics[]
  recentConnections: NetworkRecentConnection[]
  /** Real-time aggregate download throughput in bytes/sec over the recent sliding window. */
  downloadBytesPerSec?: number
  /** Latest real end-to-end exit probe latency in ms. */
  probeLatencyMs?: number | null
  updatedAt: number
}

export type NetworkTrafficEvent = {
  agent: string
  domain: string
  routeType: NetworkConnectionStatus
  bytes?: number
  /** Received (download) bytes for throughput accounting; falls back to `bytes` when omitted. */
  bytesReceived?: number
  countryCode?: string
  at?: number
  incrementConnection?: boolean
  /** Observed process or tool name, such as `gh` or `npm`. */
  sourceLabel?: string
  /** Measured end-to-end response latency for this observation. */
  latencyMs?: number | null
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
