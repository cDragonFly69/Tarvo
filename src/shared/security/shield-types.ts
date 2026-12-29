export type ShieldIsolationTier = 'off' | 'seatbelt-standard'

export type ShieldProxyProtocol = 'socks5' | 'http' | 'https'

export type ShieldProxyNode = {
  id: string
  name: string
  protocol: ShieldProxyProtocol
  host: string
  port: number
  username?: string
  password?: string
  regionLabel?: string
  timezone?: string
}

export type ShieldAccountBinding = {
  agent: string
  accountKey: string
  nodeId: string
  trustedExitIp?: string
  trustedCountry?: string
  trustedTimezone?: string
  trustedAt?: number
}

export type ShieldSettings = {
  enabled: boolean
  isolationTier: ShieldIsolationTier
  killSwitchEnabled: boolean
  blockOnExitDrift: boolean
  scrubEnvironment: boolean
  blockPersonalPrivacyPaths: boolean
  nodes: ShieldProxyNode[]
  bindings: ShieldAccountBinding[]
  isolationDefaultVersion?: number
}

export type ShieldHealthSnapshot = {
  probedAt: number
  staleAfterMs: number
  exitIp?: string
  country?: string
  city?: string
  isp?: string
  timezone?: string
  hosting?: boolean
  proxy?: boolean
  dnsLeak: boolean
  ipv6Leak: boolean
  seatbeltAvailable: boolean
  killSwitchReady: boolean
  driftDetected: boolean
  lastBlockedReason?: string
}

export type ShieldAccountTarget = {
  agent: string
  accountKey: string
}

export type ShieldSnapshot = {
  settings: ShieldSettings
  health: ShieldHealthSnapshot | null
  profileRoot?: string
}

export type ShieldNodeTestResult = {
  ok: boolean
  nodeId: string
  latencyMs?: number
  error?: string
  exitIp?: string
  country?: string
  timezone?: string
}

export type ShieldRedactedReport = {
  generatedAt: string
  markdown: string
  summary: {
    enabled: boolean
    isolationTier: ShieldIsolationTier
    nodeCount: number
    bindingCount: number
    seatbeltAvailable: boolean
    blockedCount: number
  }
}

export type ShieldAutoConfigureResult = {
  ok: boolean
  snapshot: ShieldSnapshot
  detectedNode?: ShieldProxyNode
  message: string
}

export type ShieldApi = {
  autoConfigureShieldProxy: (params?: {
    agent?: string
    accountKey?: string
  }) => Promise<ShieldAutoConfigureResult>
  getShieldSnapshot: (params?: { agent?: string; accountKey?: string }) => Promise<ShieldSnapshot>
  updateShieldSettings: (patch: Partial<ShieldSettings>) => Promise<ShieldSnapshot>
  upsertShieldNode: (node: ShieldProxyNode) => Promise<ShieldSnapshot>
  deleteShieldNode: (nodeId: string) => Promise<ShieldSnapshot>
  testShieldNode: (nodeId: string) => Promise<ShieldNodeTestResult>
  bindShieldAccount: (binding: ShieldAccountBinding) => Promise<ShieldSnapshot>
  clearShieldTrustedExit: (target: ShieldAccountTarget) => Promise<ShieldSnapshot>
  probeShieldHealth: (params?: {
    agent?: string
    accountKey?: string
    forceRefresh?: boolean
  }) => Promise<ShieldHealthSnapshot>
  exportRedactedShieldReport: () => Promise<ShieldRedactedReport>
  onShieldSnapshotChange?: (listener: (snapshot: ShieldSnapshot) => void) => () => void
}

export const SHIELD_HEALTH_STALE_AFTER_MS = 30 * 60 * 1000
export const SHIELD_REDACTED_PASSWORD_MASK = '********'

export const SHIELD_ISOLATION_DEFAULT_VERSION = 2

export const DEFAULT_SHIELD_SETTINGS: ShieldSettings = {
  enabled: true,
  isolationTier: 'seatbelt-standard',
  killSwitchEnabled: true,
  blockOnExitDrift: true,
  scrubEnvironment: true,
  blockPersonalPrivacyPaths: true,
  nodes: [],
  bindings: [],
  isolationDefaultVersion: SHIELD_ISOLATION_DEFAULT_VERSION
}
