/**
 * 复刻自 Muyu 2.0.15 `out/shared/muyu/environment-check/environment-check-types.js`
 * （证据：.dravion/muyu-environment-reference, app.asar sha256 8cb0f5ed…）。
 * 检测本机网络与本地环境是否与代理 IP 一致，以及 AI 接口能否匿名连通。
 */

export const MUYU_ENVIRONMENT_CHECK_ITEM_IDS = [
  'proxy-ip',
  'ip-stability',
  'dns-leak',
  'location-services',
  'timezone',
  'location-match',
  'system-language',
  'ai-connectivity'
] as const

export const MUYU_AI_CONNECTIVITY_IDS = [
  'claude',
  'codex',
  'antigravity',
  'grok',
  'cursor'
] as const

export type MuyuEnvironmentCheckItemId = (typeof MUYU_ENVIRONMENT_CHECK_ITEM_IDS)[number]
export type MuyuAiConnectivityId = (typeof MUYU_AI_CONNECTIVITY_IDS)[number]

export type MuyuEnvironmentCheckStatus = 'pass' | 'warn' | 'unavailable'

export type MuyuEnvironmentCheckReason =
  | 'ok'
  | 'mainland-china'
  | 'mainland-china-and-mismatch'
  | 'mismatch'
  | 'clock-skew'
  | 'no-proxy'
  | 'proxy-unreachable'
  | 'restricted-region'
  | 'datacenter-ip'
  | 'dns-mismatch'
  | 'unavailable'
  | 'location-disabled'
  | 'location-enabled'
  | 'rotating-ip'
  | 'dual-stack-flap'
  | 'country-jump'
  | 'frequent-ip-change'
  | 'ai-region-blocked'
  | 'ai-unreachable'
  | 'ai-dns-leak'
  | 'external-claude-desktop'
  | 'shell-dotfile-conflict'
  | 'wsl-proxy-bridge'

export type MuyuEnvironmentSettingsPane =
  | 'network'
  | 'location-services'
  | 'timezone'
  | 'region'
  | 'language'

export type MuyuEnvironmentFixKind = 'auto' | 'manual' | null

export type MuyuEnvironmentCheckItem = {
  id: MuyuEnvironmentCheckItemId
  status: MuyuEnvironmentCheckStatus
  mainlandChina: boolean
  reason: MuyuEnvironmentCheckReason
  fixKind: MuyuEnvironmentFixKind
  settingsPane: MuyuEnvironmentSettingsPane | null
}

export type MuyuCoordinates = { latitude: number; longitude: number }

export type MuyuRouteKind = 'proxy-setting' | 'system-proxy' | 'local-proxy' | 'tunnel' | 'none'

export type MuyuEnvironmentRoute = {
  kind: MuyuRouteKind
  proxyUrl?: string
  via?: string
  ipv6?: boolean
  takeover: boolean
}

export type MuyuProxyIpHostingKind = 'datacenter' | 'isp' | 'unknown'

export type MuyuProxyIp = {
  ip: string
  countryCode: string | null
  countryName: string | null
  region: string | null
  city: string | null
  timezone: string | null
  utcOffsetMinutes: number | null
  languages: string[]
  isp: string | null
  asn?: number | null
  hostingKind: MuyuProxyIpHostingKind
  coordinates: MuyuCoordinates | null
  dnsCountryCode?: string | null
}

export type MuyuLocationServicesState = 'enabled' | 'disabled' | 'unavailable'

export type MuyuLocalEnvironment = {
  platform: string
  locationServicesState: MuyuLocationServicesState
  timezone: string | null
  rawTimezoneName: string | null
  utcOffsetMinutes: number
  regionCode: string | null
  geolocationCountryCode: string | null
  geolocationCoordinates: MuyuCoordinates | null
  systemLanguage: string | null
  systemLocale: string | null
  externalClaudeDesktopRunning?: boolean
  shellDotfileConflicts?: string[]
  wslProxyBridgeUnavailable?: boolean
}

export type MuyuAiEndpointStatus = 'reachable' | 'region-blocked' | 'unreachable'

export type MuyuAiEndpointProbe = {
  id: MuyuAiConnectivityId
  label: string
  host: string
  status: MuyuAiEndpointStatus
  latencyMs: number | null
  httpStatus: number | null
}

export type MuyuDnsResolver = {
  ip: string
  countryCode: string | null
  countryName: string | null
  isp: string | null
}

export type MuyuDnsLeakMode = 'muyu-doh' | 'proxy-app' | 'direct'

export type MuyuDnsLeak = {
  mode: MuyuDnsLeakMode
  dohCountryCode: string | null
  resolvers: MuyuDnsResolver[]
}

export type MuyuAiConnectivity = {
  endpoints: MuyuAiEndpointProbe[]
  clockSkewMs: number | null
  dnsLeak?: MuyuDnsLeak | null
}

export type MuyuIpFamily = 'ipv4' | 'ipv6'

export type MuyuIpSample = {
  ip: string
  countryCode: string | null
  family: MuyuIpFamily
  host: string
  latencyMs: number
  at: number
}

export type MuyuIpStabilityVerdict =
  | 'unavailable'
  | 'country-jump'
  | 'dual-stack-flap'
  | 'rotating-ip'
  | 'frequent-ip-change'
  | 'stable'
  | 'monitoring'

export type MuyuIpStabilityMetrics = {
  currentIp: string | null
  currentIpSince: number | null
  currentIpStableSince?: number | null
  recentTransitions?: { at: number; ip: string; countryCode: string | null }[]
  updatedAt: number
  burstSampleCount: number
  burstDistinctIps: number
  burstDistinctCountries: number
  transitions24h: number
  distinctIps30d: number
  countryJumps24h: number
  countryJumps7d: number
  dualStackFlap: boolean
}

export type MuyuIpStabilityState = MuyuIpStabilityMetrics & {
  scope: string
  currentCountryCode: string | null
  burstSamples: MuyuIpSample[]
}

export type MuyuIpStability = MuyuIpStabilityMetrics & {
  currentCountryCode: string | null
  burstSamples: MuyuIpSample[]
  verdict: MuyuIpStabilityVerdict
}

export type MuyuEnvironmentCheckReport = {
  checkedAt: number
  route: MuyuEnvironmentRoute
  proxyIp: MuyuProxyIp | null
  ipStability?: MuyuIpStability
  dnsLeak?: MuyuDnsLeak
  local: MuyuLocalEnvironment
  aiConnectivity: MuyuAiConnectivity | null
  items: MuyuEnvironmentCheckItem[]
  hasMainlandChinaWarning: boolean
  hasAnyWarning: boolean
  allPassed: boolean
  hasAutoFixableItems: boolean
}

export type MuyuEnvironmentBackupSummary = {
  itemId: MuyuEnvironmentCheckItemId
  backedUpAt: number
  summary: string
}

export type MuyuEnvironmentRestoreFailure = {
  itemId: MuyuEnvironmentCheckItemId
  message: string
}

export type MuyuEnvironmentRestoreResult = {
  report: MuyuEnvironmentCheckReport
  restoredItems: MuyuEnvironmentCheckItemId[]
  failures: MuyuEnvironmentRestoreFailure[]
  backups: MuyuEnvironmentBackupSummary[]
  cancelledByUser: boolean
  requiresLogoutOrRestart: boolean
}

export type MuyuEnvironmentFixResult = {
  report: MuyuEnvironmentCheckReport
  fixedItems: MuyuEnvironmentCheckItemId[]
  manualItems: MuyuEnvironmentCheckItemId[]
  backups: MuyuEnvironmentBackupSummary[]
  cancelledByUser: boolean
  requiresLogoutOrRestart: boolean
}
