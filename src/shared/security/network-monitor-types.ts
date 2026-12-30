import type {
  NetworkDeepAuditOptimizeResult,
  NetworkDeepAuditReport
} from './network-deep-audit-types'

export * from './network-deep-audit-types'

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

export type NetworkEgressNetworkType =
  | 'isp'
  | 'hosting'
  | 'business'
  | 'education'
  | 'government'
  | 'banking'
  | 'unknown'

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
  /** Exit geolocation latitude in degrees (-90..90), when reported by the probe source. */
  latitude?: number
  /** Exit geolocation longitude in degrees (-180..180), when reported by the probe source. */
  longitude?: number
  /** Two-letter ISO country code where the IP block/carrier is registered (WHOIS/ASN), e.g. "ES". */
  registeredCountryCode?: string
  /** Localized country name for the registered region, e.g. "西班牙". */
  registeredCountryName?: string
  /** True when physical exit countryCode and registeredCountryCode are valid 2-letter codes and differ. */
  isBroadcastIp?: boolean
  /** Organization / ASN owner reported by exit geolocation. */
  org?: string
  /** Carrier / company name reported by exit intelligence, e.g. "AIRE NETWORKS...". */
  carrierName?: string
  /** Carrier website domain reported by exit intelligence, e.g. "airenetworks.es". */
  carrierDomain?: string
  /** Network classification reported by exit intelligence. */
  networkType?: NetworkEgressNetworkType
  /** ISP name reported by exit geolocation. */
  isp?: string
  /** Autonomous System number/label, e.g. "AS6282". */
  asn?: string
  /** Organization name owning the Autonomous System, e.g. "Fiber Optical Network LLC". */
  asnOrg?: string
  /** BGP routed CIDR block, e.g. "80.174.60.0/22". */
  routeCidr?: string
  /** Reverse DNS hostname when available, or null when unknown. */
  hostname?: string | null
  /** IANA timezone identifier for the exit location, e.g. "America/Los_Angeles". */
  timezone?: string
  /** Matched abuse/risk categories (empty array when clean). */
  abuseList?: string[]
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
  /** Detected local proxy application name (e.g. "FlClash", "Clash Verge", "Surge"). */
  proxyAppName?: string
  /** Safe PNG data URL (`data:image/png;base64,...`) extracted from the detected proxy app bundle. */
  proxyAppIconDataUrl?: string
  egress: NetworkEgress | null
  totals: { blocked: number; direct: number }
  agents: NetworkAgentMetrics[]
  recentConnections: NetworkRecentConnection[]
  /** Real-time aggregate download throughput in bytes/sec over the recent sliding window. */
  downloadBytesPerSec?: number
  /** Wall clock used for the one-second activity buckets, independent of the last event. */
  activitySampledAt?: number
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

export type ProxyControllerGroupKind =
  | 'selector'
  | 'url-test'
  | 'fallback'
  | 'load-balance'
  | 'other'

export type ProxyControllerState = {
  available: boolean
  controllerType?: 'clash' | 'mihomo' | 'sing-box' | 'unknown'
  groupName?: string
  groupKind?: ProxyControllerGroupKind
  /** True when the active route goes through a URLTest / Fallback / LoadBalance group. */
  isAutoSwitch: boolean
  autoGroupName?: string
  /** Currently active concrete exit node name. */
  currentNode?: string
  /** Raw selection on the controllable group (may be an auto-switch group name). */
  selectedOption?: string
  /** Concrete candidate nodes that can be pinned on the controllable group. */
  candidateNodes: string[]
  /** True when pinned in this session and eligible for one-click restore. */
  isPinned: boolean
  previousSelection?: string
}

export type PinProxyNodeRequest = {
  /** Specific node name to pin; defaults to current active node when omitted. */
  node?: string
  /** Restore the original selection recorded before pinning. */
  restore?: boolean
  /** Optional explicit group name; defaults to detected primary group. */
  groupName?: string
}

export type NetworkLeakResult = { dnsLeak: boolean; ipv6Leak: boolean }

export type NetworkMonitorApi = {
  getNetworkMonitorSnapshot: () => Promise<NetworkMonitorSnapshot>
  refreshNetworkEgress: () => Promise<NetworkMonitorSnapshot>
  setNetworkMonitorActive: (active: boolean) => void
  onNetworkMonitorUpdate: (cb: (snapshot: NetworkMonitorSnapshot) => void) => () => void
  onNetworkMonitorLiveEvent?: (cb: (event: NetworkMonitorLiveEvent) => void) => () => void
  getProxyControllerState?: () => Promise<ProxyControllerState>
  pinProxyNode?: (request?: PinProxyNodeRequest) => Promise<ProxyControllerState>
  checkNetworkLeaks?: (options?: { forceRefresh?: boolean }) => Promise<NetworkLeakResult>
  runNetworkDeepAudit?: () => Promise<NetworkDeepAuditReport>
  optimizeNetworkDeepAudit?: () => Promise<NetworkDeepAuditOptimizeResult>
}
