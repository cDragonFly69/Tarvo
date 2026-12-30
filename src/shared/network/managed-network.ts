import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export type NetworkSource = 'app' | 'browser' | 'claude' | 'executor' | 'system'
export type NetworkScope = 'computer' | 'managed'
export const NETWORK_NO_FIXED_REMOTE_HOST = '*'

export type ClaudeIpLockPolicy = 'strict-ip' | 'region-only' | 'off'

export const claudeAccountProxyConfigSchema = lazyZodSchema(() =>
  z.strictObject({
    enabled: z.boolean().default(true),
    proxyUrl: z.string().max(2048).default(''),
    upstreamProxyUrl: z.string().max(2048).default('')
  })
)
export type ClaudeAccountProxyConfig = z.infer<typeof claudeAccountProxyConfigSchema>

export const managedNetworkSettingsSchema = lazyZodSchema(() =>
  z.strictObject({
    strictProxy: z.boolean(),
    proxyUrl: z.string().max(2048),
    blockedHosts: z.array(z.string().max(253)).max(100),
    claudeProxy: z.strictObject({
      mode: z.enum(['auto', 'inherit', 'proxy', 'direct']),
      url: z.string().max(2048)
    }),
    claudeProcessGuard: z.boolean().default(true),
    claudeTelemetryBlock: z.boolean().default(true),
    claudeIpLockPolicy: z.enum(['strict-ip', 'region-only', 'off']).default('strict-ip'),
    claudeDnsConsistencyGuard: z.boolean().default(true),
    claudeEncryptedDnsFallback: z.boolean().optional(),
    claudeControllerUrl: z.string().trim().max(128).optional(),
    claudeNodeLock: z
      .strictObject({
        origin: z.string().max(128),
        group: z.string().min(1).max(256),
        node: z.string().min(1).max(256)
      })
      .optional(),
    claudeDatacenterIpBlock: z.boolean().default(false),
    claudeAccountProxies: z.record(z.string().max(128), claudeAccountProxyConfigSchema).default({})
  })
)
export type ManagedNetworkSettings = z.infer<typeof managedNetworkSettingsSchema>

export const DEFAULT_MANAGED_NETWORK_SETTINGS: ManagedNetworkSettings = {
  strictProxy: false,
  proxyUrl: '',
  blockedHosts: [],
  claudeProxy: { mode: 'auto', url: '' },
  claudeProcessGuard: true,
  claudeTelemetryBlock: true,
  claudeIpLockPolicy: 'strict-ip',
  claudeDnsConsistencyGuard: true,
  claudeEncryptedDnsFallback: true,
  claudeDatacenterIpBlock: false,
  claudeAccountProxies: {}
}

export const managedNetworkStateSchema = lazyZodSchema(() =>
  z.strictObject({
    settings: managedNetworkSettingsSchema,
    revision: z.number().int().nonnegative()
  })
)
export type ManagedNetworkState = z.infer<typeof managedNetworkStateSchema>
export type ManagedNetworkStatus = ManagedNetworkState & {
  protectionActive: boolean
  /** Claude is blocked whenever strict proxy is off. */
  claudeRequiresStrictProxy?: boolean
}

export type NetworkEntry = {
  id: string
  host: string
  port: string
  protocol: string
  source: NetworkSource
  state: 'open' | 'completed' | 'failed' | 'blocked'
  route: 'direct' | 'proxy' | 'blocked' | null
  proxyEndpoint?: string
  routeCandidates?: string[]
  routeEvidence?: 'connection' | 'session'
  routeError?: string
  fromCache?: boolean
  startedAt: number
  endedAt?: number
  bytesSent: number | null
  bytesReceived: number | null
  error?: string
  processName?: string
  pid?: number
  localAddress?: string
  localPort?: string
  networkInterface?: string
  socketState?: string
}

export type NetworkSnapshot = {
  entries: NetworkEntry[]
  scope: NetworkScope
  totalEntries: number
}

export type ClaudeProxyBlockReason =
  | 'proxy-unreachable'
  | 'proxy-stalled'
  | 'proxy-missing'
  | 'egress-anomaly'
  | 'country-jump'
  | 'frequent-ip-change'
  | 'ip-change'
  | 'dns-mismatch'
  | 'restricted-region'
  | 'datacenter-ip'
  | 'system-suspending'
  | 'strict-proxy-off'

export type ClaudeEgressAlertDetail = {
  previousIp?: string | null
  currentIp?: string | null
  previousCountry?: string | null
  currentCountry?: string | null
  dnsCountry?: string | null
  exitKind?: 'native-residential' | 'dual-isp' | 'datacenter' | 'unknown' | null
  baselineAt?: number | null
  unstableSince?: number
  currentIpStableSince?: number | null
  stableElapsedMs?: number
  requiredStableMs?: number
}

export type ClaudeBlockedRequestKind = 'http' | 'connect' | 'websocket' | 'tunnel_cut'

export type ClaudeBlockedRequestEntry = {
  id: string
  timestamp: number
  host: string
  port?: number
  kind: ClaudeBlockedRequestKind
  method?: string
  reasonCode: ClaudeProxyBlockReason
  reasonMessage: string
  proxyUrl?: string | null
}

export type ClaudeProxyGuardState = {
  blocked: boolean
  reason: ClaudeProxyBlockReason | null
  proxyEndpoint: string | null
  blockedAt: number | null
  recoveredAt: number | null
  blockedRequestCount: number
  blockedCount: number
  recentBlockedRequests: ClaudeBlockedRequestEntry[]
  suggestedSystemProxyUrl?: string | null
  egressDetail?: ClaudeEgressAlertDetail | null
}

export type ClaudeLeakHealthCheckItem = {
  id:
    | 'proxy'
    | 'tun'
    | 'dns'
    | 'ipv6'
    | 'external-claude'
    | 'shell-config'
    | 'clock-skew'
    | 'proxy-node'
  status: 'ok' | 'warn' | 'error'
  summary: string
  detail?: string
  fixCommand?: string
}

export type ClaudeSameIpSwitchAlert = {
  id: string
  accountId: string
  otherAccountId: string
  exitIp: string
  detectedAt: number
}

export type ClaudeLeakHealthReport = {
  checkedAt: number
  mode: ManagedNetworkSettings['claudeProxy']['mode']
  strictProxy: boolean
  protectionActive: boolean
  resolvedProxy: string | null
  proxySource: 'manual' | 'system' | 'cached' | 'none'
  proxyGuard?: ClaudeProxyGuardState
  currentNode?: ManagedNetworkSettings['claudeNodeLock']
  canRestoreNode?: boolean
  items: ClaudeLeakHealthCheckItem[]
}
