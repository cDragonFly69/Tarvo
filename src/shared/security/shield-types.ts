export type ShieldIsolationTier = 'off' | 'seatbelt-standard' | 'vm-isolation'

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

export type ShieldVmMemoryReclaimState =
  | 'scheduled'
  | 'reclaiming'
  | 'reclaimed'
  | 'kept-other-containers'
  | 'idle'

/** Why an idle reclaim left the virtual environment running. The UI maps this, never `message`. */
export type ShieldVmMemoryReclaimReason =
  | 'active-sessions'
  | 'probe-unavailable'
  | 'unsupported-backend'

export type ShieldVmMemoryReclaim = {
  state: ShieldVmMemoryReclaimState
  scheduledAt?: number
  executeAt?: number
  message?: string
  reason?: ShieldVmMemoryReclaimReason
}

export type ShieldSettings = {
  enabled: boolean
  isolationTier: ShieldIsolationTier
  killSwitchEnabled: boolean
  blockOnExitDrift: boolean
  scrubEnvironment: boolean
  blockPersonalPrivacyPaths: boolean
  /** Pause the virtual environment after isolation closes and nothing else is running. */
  autoStopVmOnClose: boolean
  nodes: ShieldProxyNode[]
  bindings: ShieldAccountBinding[]
  isolationDefaultVersion?: number
}

type VmSummary = {
  networkMode?: 'transparent-tun' | 'loopback-bridge'
  identityHostname?: string
}
export type ShieldVmRuntimeStatus = VmSummary & {
  available: boolean
  backend: 'lima-vz' | 'orbstack' | 'container' | 'none'
  version: string | null
  vmName: string | null
  state: 'running' | 'stopped' | 'missing'
  installHint: string
  installedAppName?: 'OrbStack' | 'Docker'
}
export type ShieldHealthSnapshot = VmSummary & {
  vmRuntime: ShieldVmRuntimeStatus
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

export type ShieldEnvironmentSwitchSummary = {
  target: 'host' | 'container'
  recycledCount: number
  deferredCount: number
}

export type ShieldSnapshot = {
  settings: ShieldSettings
  health: ShieldHealthSnapshot | null
  vmIsolationNotice?: string
  profileRoot?: string
  environmentSwitch?: ShieldEnvironmentSwitchSummary
  vmMemoryReclaim?: ShieldVmMemoryReclaim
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

export type ShieldLaunchVmAppResult = {
  ok: boolean
  appName?: 'OrbStack' | 'Docker'
  vmRuntime: ShieldVmRuntimeStatus
  message: string
}

export type ShieldVmSetupStep =
  | 'starting-vm'
  | 'waiting-ready'
  | 'configuring-isolation'
  | 'completed'
  | 'failed'

export type ShieldVmSetupProgress = {
  runId: string
  active: boolean
  step: ShieldVmSetupStep
  stepIndex: 1 | 2 | 3
  totalSteps: 3
  appName?: 'OrbStack' | 'Docker'
  message: string
  error?: string
  vmRuntime?: ShieldVmRuntimeStatus
  snapshot?: ShieldSnapshot
  updatedAt: number
}

export const SHIELD_VM_SETUP_IDLE_RUN_ID = 'idle'

export function createIdleShieldVmSetupProgress(): ShieldVmSetupProgress {
  return {
    runId: SHIELD_VM_SETUP_IDLE_RUN_ID,
    active: false,
    step: 'failed',
    stepIndex: 1,
    totalSteps: 3,
    message: '',
    updatedAt: 0
  }
}

export type ShieldApi = {
  probeShieldVmRuntime: () => Promise<ShieldVmRuntimeStatus>
  bootstrapShieldVm: () => Promise<ShieldVmRuntimeStatus>
  autoConfigureShieldProxy: (params?: {
    agent?: string
    accountKey?: string
  }) => Promise<ShieldAutoConfigureResult>
  launchShieldVmApp: () => Promise<ShieldLaunchVmAppResult>
  setupShieldVmIsolation: (params?: {
    agent?: string
    accountKey?: string
  }) => Promise<ShieldVmSetupProgress>
  getShieldVmSetupProgress: () => Promise<ShieldVmSetupProgress | null>
  openShieldVmInstallPage: () => Promise<{ ok: boolean; url: string }>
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
  reclaimShieldVmMemory: () => Promise<ShieldSnapshot>
  onShieldSnapshotChange?: (listener: (snapshot: ShieldSnapshot) => void) => () => void
}

export const SHIELD_HEALTH_STALE_AFTER_MS = 30 * 60 * 1000
export const SHIELD_REDACTED_PASSWORD_MASK = '********'
export const SHIELD_VM_ISOLATION_NOTICE = '极限隔离需要本机虚拟环境和受管代理，未就绪时将阻止启动。'

export const SHIELD_ISOLATION_DEFAULT_VERSION = 1

export const DEFAULT_SHIELD_SETTINGS: ShieldSettings = {
  enabled: false,
  isolationTier: 'off',
  killSwitchEnabled: false,
  blockOnExitDrift: false,
  scrubEnvironment: true,
  blockPersonalPrivacyPaths: true,
  autoStopVmOnClose: true,
  nodes: [],
  bindings: [],
  isolationDefaultVersion: SHIELD_ISOLATION_DEFAULT_VERSION
}
