import type {
  NetworkAgentMetrics,
  NetworkConnectionStatus,
  NetworkMonitorAgentId,
  NetworkRecentConnection
} from '../../../../../../shared/security/network-monitor-types'

export const NETWORK_AGENT_LABELS: Record<NetworkMonitorAgentId, string> = {
  tavro: 'Tavro',
  claude: 'Claude',
  codex: 'Codex',
  grok: 'Grok',
  antigravity: 'Antigravity',
  deepseek: 'DeepSeek Harness',
  zcode: 'ZCode',
  cursor: 'Cursor',
  other: '其他服务'
}

export const NETWORK_PANEL_AGENTS: readonly NetworkMonitorAgentId[] = [
  'tavro',
  'claude',
  'codex',
  'grok',
  'antigravity',
  'deepseek',
  'zcode'
]

const NO_OBSERVED_CONNECTIONS = { requests: 0, bytes: 0 }

export type ObservedAgentConnections = { requests: number; bytes: number }

function hasActiveActivityBuckets(buckets: readonly number[] | undefined): boolean {
  return Array.isArray(buckets) && buckets.some((value) => Number.isFinite(value) && value > 0)
}

function hasMeasuredLatency(latencyMs: number | null | undefined): boolean {
  return typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs > 0
}

/** True when this agent has already moved traffic, requests, blocks, direct connections, active buckets, or latency. */
export function agentShowsNetworkActivity(
  entry: NetworkAgentMetrics,
  observed: ObservedAgentConnections = NO_OBSERVED_CONNECTIONS
): boolean {
  return (
    entry.bytesTotal > 0 ||
    observed.bytes > 0 ||
    observed.requests > 0 ||
    entry.blockedCount > 0 ||
    entry.directCount > 0 ||
    hasActiveActivityBuckets(entry.activityBuckets) ||
    hasMeasuredLatency(entry.latencyMs)
  )
}

export function observedConnectionsByAgent(
  connections: readonly NetworkRecentConnection[]
): Map<NetworkMonitorAgentId, ObservedAgentConnections> {
  const observed = new Map<NetworkMonitorAgentId, ObservedAgentConnections>()
  for (const connection of connections) {
    const current = observed.get(connection.agent) ?? { requests: 0, bytes: 0 }
    // A row can arrive before count/bytes are filled in. Missing numbers must not become NaN.
    current.requests += Number.isFinite(connection.count) ? connection.count : 0
    current.bytes += connection.bytesTotal ?? 0
    observed.set(connection.agent, current)
  }
  return observed
}

/**
 * Providers that should appear in the network list.
 * Only agents with traffic, requests, blocks, direct connections, or a connection row are shown.
 * When nobody has connected, the list stays empty and the panel shows the empty hint.
 */
export function selectVisibleNetworkAgents(
  agents: readonly NetworkAgentMetrics[],
  connections: readonly NetworkRecentConnection[]
): NetworkAgentMetrics[] {
  const observed = observedConnectionsByAgent(connections)
  const connected = new Set(connections.map((connection) => connection.agent))
  return agents.filter(
    (entry) =>
      agentShowsNetworkActivity(entry, observed.get(entry.agent)) || connected.has(entry.agent)
  )
}

export const NETWORK_ROUTE_LABELS: Record<NetworkConnectionStatus, string> = {
  proxied: '经代理转发（安全）',
  direct: '直连',
  blocked: '已拦截'
}

const FALLBACK_REGION_NAMES: Record<string, string> = {
  ES: '西班牙',
  US: '美国',
  JP: '日本',
  SG: '新加坡',
  GB: '英国',
  UK: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  HK: '中国香港',
  TW: '中国台湾',
  KR: '韩国',
  ZZ: '未知地区'
}

let regionDisplayNames: Intl.DisplayNames | null | undefined

function getRegionDisplayNames(): Intl.DisplayNames | null {
  if (regionDisplayNames !== undefined) {
    return regionDisplayNames
  }
  try {
    regionDisplayNames = new Intl.DisplayNames(['zh-CN'], { type: 'region' })
  } catch {
    regionDisplayNames = null
  }
  return regionDisplayNames
}

/** Plain-language Chinese name for a two-letter exit region code; unknown codes stay readable. */
export function regionNameFromCode(code: string | undefined): string {
  const upper = (code ?? '').trim().toUpperCase()
  if (!upper || upper === '--') {
    return '未知地区'
  }
  const mapped = FALLBACK_REGION_NAMES[upper]
  if (mapped) {
    return mapped
  }
  try {
    const display = getRegionDisplayNames()?.of(upper)
    if (display && display.toUpperCase() !== upper) {
      return display
    }
  } catch {
    // Non-region codes (e.g. EU) fall through to the raw code.
  }
  return upper
}

/** `西班牙 (ES)` / `西班牙` when no code is known. */
export function formatRegionWithCode(code: string | undefined): string {
  const upper = (code ?? '').trim().toUpperCase()
  const name = regionNameFromCode(upper)
  if (!upper || upper === '--') {
    return name
  }
  return `${name} (${upper})`
}

export function formatTrafficBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B'
  }
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    const text = (bytes / 1024).toFixed(1)
    return `${text.endsWith('.0') ? text.slice(0, -2) : text} KB`
  }
  return `${Math.round(bytes)} B`
}

export function formatTrafficSubtitle(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return ''
  }
  return `流量 ${formatTrafficBytes(bytes)}`
}

export function formatDownloadRate(bytesPerSec: number | undefined): string {
  if (typeof bytesPerSec !== 'number' || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return '0 KB/s'
  }
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
  }
  if (bytesPerSec >= 1024) {
    const kb = bytesPerSec / 1024
    const text = kb >= 10 ? String(Math.round(kb)) : kb.toFixed(1).replace(/\.0$/, '')
    return `${text} KB/s`
  }
  return '1 KB/s'
}

export const MASKED_IP_PLACEHOLDER = '•••.•••.•••.•••'

export function maskIpAddress(ip: string): string {
  const trimmed = ip.trim()
  if (!trimmed) {
    return ''
  }
  return MASKED_IP_PLACEHOLDER
}

export function formatTimezoneLocalTime(
  timezone: string | undefined,
  now: number = Date.now()
): string | null {
  const tz = timezone?.trim()
  if (!tz) {
    return null
  }
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: tz
    }).format(new Date(now))
    return `${formatted} · ${tz}`
  } catch {
    return null
  }
}

export function formatConnectionMoment(
  lastSeenAt: number | undefined,
  now: number = Date.now()
): string {
  if (!lastSeenAt || lastSeenAt <= 0) {
    return '还没记录到时间'
  }
  const elapsed = Math.max(0, now - lastSeenAt)
  if (elapsed < 5_000) {
    return '刚刚'
  }
  if (elapsed < 60_000) {
    return `${Math.floor(elapsed / 1000)} 秒前`
  }
  if (elapsed < 3_600_000) {
    return `${Math.floor(elapsed / 60_000)} 分钟前`
  }
  if (elapsed < 86_400_000) {
    return `${Math.floor(elapsed / 3_600_000)} 小时前`
  }
  return `${Math.floor(elapsed / 86_400_000)} 天前`
}

export function formatConnectionClock(lastSeenAt: number | undefined): string {
  if (!lastSeenAt || lastSeenAt <= 0) {
    return '--:--:--'
  }
  const date = new Date(lastSeenAt)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** Stable identity for a recent-connection row across snapshot refreshes. */
export function connectionRowKey(
  connection: Pick<NetworkRecentConnection, 'domain' | 'agent' | 'routeType' | 'countryCode'>
): string {
  return [
    connection.domain,
    connection.agent,
    connection.routeType,
    (connection.countryCode ?? '').toUpperCase()
  ].join('|')
}
