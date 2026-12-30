export type NetworkDeepAuditSeverity = 'ok' | 'warn' | 'error' | 'info'

export type NetworkDeepAuditCheckId =
  | 'multi-endpoint'
  | 'ipv6-egress'
  | 'proxy-headers'
  | 'tcp-stack'
  | 'latency-gap'
  | 'ai-platforms'
  | 'quic-udp'

export type NetworkDeepAuditOptimizeActionId =
  | 'enable-claude-guard'
  | 'enable-strict-proxy'
  | 'enable-encrypted-dns'
  | 'enable-telemetry-block'
  | 'pin-current-node'
  | 'select-fastest-node'
  | 'trust-egress-baseline'
  | 'disable-ipv6-manual'
  | 'l3-vpn-guidance'

export type NetworkDeepAuditEndpoint = {
  id: 'observer' | 'ipv4' | 'cloudflare'
  label: string
  ip: string | null
  countryCode?: string
  countryName?: string
  asn?: string
  org?: string
  colo?: string
  latencyMs: number | null
  error?: string
}

export type NetworkDeepAuditIpv6 = {
  reachable: boolean
  ip: string | null
  localPublicAddresses: string[]
  bypassDetected: boolean
}

export type NetworkDeepAuditProxyHeaders = {
  available: boolean
  via: string | null
  forwarded: string | null
  xForwardedFor: string | null
  otherDetected: string[]
  leaked: boolean
}

export type NetworkDeepAuditTcpOs = 'linux' | 'windows' | 'macos' | 'unknown'

export type NetworkDeepAuditTcpStack = {
  available: boolean
  synOs: NetworkDeepAuditTcpOs
  ttl: number | null
  initialTtl: number | null
  hops: number | null
  mss: number | null
  mtu: number | null
  windowSize: number | null
  windowScale: number | null
  ja4t: string | null
  p0f: string | null
  osMismatch: boolean
  isWindowsRelay: boolean
  lowMss: boolean
}

export type NetworkDeepAuditLatencyGap = {
  available: boolean
  clientRttMs: number | null
  observerRttMs: number | null
  gapMs: number | null
  proxySuspected: boolean
  highRelayOverhead: boolean
}

export type NetworkDeepAuditAiPlatformHost =
  | 'claude.ai'
  | 'api.anthropic.com'
  | 'chatgpt.com'
  | 'api.openai.com'

export type NetworkDeepAuditAiPlatform = {
  host: NetworkDeepAuditAiPlatformHost
  label: string
  ip: string | null
  countryCode?: string
  countryName?: string
  colo?: string
  latencyMs: number | null
  reachable: boolean
  consistentWithPrimary: boolean
  restrictedRegion: boolean
}

export type NetworkDeepAuditQuicUdp = {
  quicDisabledInApp: boolean
  webrtcNonProxiedUdpDisabled: boolean
  udpReachable: boolean
  udpSourceIp: string | null
  tcpSourceIp: string | null
  udpBypassLeak: boolean
  http3Observed: boolean
}

export type NetworkDeepAuditItem = {
  id: NetworkDeepAuditCheckId
  status: NetworkDeepAuditSeverity
  autoFixable: boolean
  recommendedActions: NetworkDeepAuditOptimizeActionId[]
  manualCommand?: string
}

export type NetworkDeepAuditReport = {
  checkedAt: number
  localPlatform: 'darwin' | 'win32' | 'linux' | 'other'
  proxyUrl: string | null
  primaryIp: string | null
  primaryCountryCode?: string
  primaryCountryName?: string
  primaryAsn?: string
  primaryOrg?: string
  endpoints: NetworkDeepAuditEndpoint[]
  endpointsConsistent: boolean
  ipv6: NetworkDeepAuditIpv6
  proxyHeaders: NetworkDeepAuditProxyHeaders
  tcpStack: NetworkDeepAuditTcpStack
  latencyGap: NetworkDeepAuditLatencyGap
  aiPlatforms: NetworkDeepAuditAiPlatform[]
  quicUdp: NetworkDeepAuditQuicUdp
  items: NetworkDeepAuditItem[]
  issueCount: number
  autoFixableCount: number
  proxyControllerAvailable: boolean
  proxyAutoSwitchActive: boolean
  currentProxyNode?: string
}

export type NetworkDeepAuditAppliedStep = {
  action: NetworkDeepAuditOptimizeActionId
  ok: boolean
  detail: string
}

export type NetworkDeepAuditManualStep = {
  action: NetworkDeepAuditOptimizeActionId
  command?: string
}

export type NetworkDeepAuditOptimizeResult = {
  applied: NetworkDeepAuditAppliedStep[]
  skipped: { action: NetworkDeepAuditOptimizeActionId; reason: string }[]
  manualItems: NetworkDeepAuditManualStep[]
  requiresRestartForQuic: boolean
  switchedNode?: { from?: string; to: string; latencyMs?: number }
  report: NetworkDeepAuditReport
}
