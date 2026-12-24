import type {
  ManagedNetworkStatus,
  ClaudeLeakHealthReport
} from '../../../../../../shared/network/managed-network'
import type {
  ShieldEnvironmentSwitchSummary,
  ShieldVmMemoryReclaim,
  ShieldVmRuntimeStatus,
  ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'

export type ShieldEngineId = 'claude' | 'codex' | 'antigravity' | 'deepseek' | 'grok'

export type ShieldTier = 'off' | 'standard' | 'container'

export type ShieldNodeProtocol = 'socks5' | 'http' | 'https'

export type ShieldCheckId = 'seatbelt' | 'killSwitch' | 'dns' | 'ipv6'

export type ShieldCheckStatus = 'ok' | 'warn' | 'error' | 'off'

export type ShieldCheckItem = {
  id: ShieldCheckId
  status: ShieldCheckStatus
  detail?: string
}

export type ShieldIspKind = 'datacenter' | 'residential' | 'unknown'

export type ShieldExitDetails = {
  ip: string
  country: string
  region?: string
  asn: string
  org: string
  ispKind: ShieldIspKind
}

export type ShieldNode = {
  id: string
  label: string
  protocol: ShieldNodeProtocol
  host: string
  port: number
  username?: string
  password?: string
  regionNote?: string
  timezone?: string
  lastLatencyMs?: number | null
  lastTestOk?: boolean | null
}

export type ShieldNodeInput = Omit<ShieldNode, 'id' | 'lastLatencyMs' | 'lastTestOk'> & {
  id?: string
}

export type ShieldNodeTestResult = {
  nodeId: string
  ok: boolean
  latencyMs: number | null
  exit?: ShieldExitDetails
  error?: string
}

export type ShieldAccountSummary = {
  id: string
  label: string
  boundNodeId: string | null
  trustedExit: ShieldExitDetails | null
}

export type ShieldSettings = {
  tier: ShieldTier
  killSwitchEnabled: boolean
  driftGuardEnabled: boolean
  privacySanitizeEnabled: boolean
  autoStopVmOnClose?: boolean
}

export type ShieldSnapshot = {
  engine: ShieldEngineId
  account: ShieldAccountSummary
  settings: ShieldSettings
  exit: ShieldExitDetails | null
  trustedExit: ShieldExitDetails | null
  driftDetected: boolean
  proxyConnected: boolean
  lastProbedAt: number | null
  checks: readonly ShieldCheckItem[]
  nodes: readonly ShieldNode[]
  vmRuntime?: ShieldVmRuntimeStatus | null
  vmIsolationNotice?: string
  environmentSwitch?: ShieldEnvironmentSwitchSummary
  vmMemoryReclaim?: ShieldVmMemoryReclaim
}

export type ShieldChipTone = 'protected' | 'stale' | 'blocked' | 'off'

export type TavroShieldApi = {
  getShieldSnapshot: (params: { engine: ShieldEngineId }) => Promise<ShieldSnapshot>
  updateShieldSettings: (
    patch: Partial<ShieldSettings> & { engine?: ShieldEngineId }
  ) => Promise<ShieldSnapshot>
  upsertShieldNode: (node: ShieldNodeInput) => Promise<ShieldSnapshot>
  deleteShieldNode: (nodeId: string) => Promise<ShieldSnapshot>
  testShieldNode: (nodeId: string) => Promise<ShieldNodeTestResult>
  bindShieldAccount: (params: {
    engine: ShieldEngineId
    accountId: string
    proxyNodeId: string | null
  }) => Promise<ShieldSnapshot>
  clearShieldTrustedExit: (params: {
    engine: ShieldEngineId
    accountId: string
  }) => Promise<ShieldSnapshot>
  probeShieldHealth: (params: {
    engine: ShieldEngineId
    forceRefresh?: boolean
  }) => Promise<ShieldSnapshot>
  exportRedactedShieldReport: (params: { engine: ShieldEngineId }) => Promise<string>
  autoConfigureShieldProxy?: (params: {
    engine: ShieldEngineId
    accountId?: string
  }) => Promise<{ ok: boolean; snapshot: ShieldSnapshot; message?: string }>
  launchShieldVmApp?: () => Promise<{
    ok: boolean
    appName?: 'OrbStack' | 'Docker'
    vmRuntime?: ShieldVmRuntimeStatus
    message?: string
  }>
  setupShieldVmIsolation?: (params?: {
    agent?: string
    accountKey?: string
  }) => Promise<ShieldVmSetupProgress>
  getShieldVmSetupProgress?: () => Promise<ShieldVmSetupProgress | null>
  probeShieldVmRuntime?: () => Promise<ShieldVmRuntimeStatus>
  openShieldVmInstallPage?: () => Promise<{ ok: boolean; url?: string } | void>
  reclaimShieldVmMemory?: () => Promise<ShieldSnapshot>
}

export type ManagedNetworkFallbackApi = {
  get: () => Promise<ManagedNetworkStatus>
  healthCheck: () => Promise<ClaudeLeakHealthReport>
}

export type UseTavroShieldPanelResult = {
  snapshot: ShieldSnapshot
  chipTone: ShieldChipTone
  isStale: boolean
  loading: boolean
  probing: boolean
  saving: boolean
  autoConfiguring: boolean
  launchingVm: boolean
  vmSetupProgress: ShieldVmSetupProgress | null
  testingNodeId: string | null
  error: string | null
  actionNotice: string | null
  isFallbackMode: boolean
  reload: () => Promise<void>
  probeHealth: () => Promise<void>
  updateSettings: (patch: Partial<ShieldSettings>) => Promise<boolean>
  autoConfigureProxy: () => Promise<void>
  launchVmApp: () => Promise<void>
  setupVmIsolation: () => Promise<void>
  openVmInstallPage: () => Promise<void>
  openOrbStackDownload: () => Promise<void>
  switchToStandardAndAutoConfigure: () => Promise<void>
  upsertNode: (node: ShieldNodeInput) => Promise<void>
  deleteNode: (nodeId: string) => Promise<void>
  testNode: (nodeId: string) => Promise<ShieldNodeTestResult | null>
  bindAccount: (proxyNodeId: string | null) => Promise<void>
  trustNewExit: () => Promise<void>
  exportReport: () => Promise<string>
  reclaimVmMemory?: () => Promise<void>
}
