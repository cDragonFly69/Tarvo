import type {
  NetworkAgentMetrics,
  NetworkEgressStatus,
  NetworkMonitorAgentId,
  NetworkRecentConnection,
  NetworkRouteMode
} from '../../../../../../shared/security/network-monitor-types'
import { isNaturallyDirectHost } from '../../../../../../shared/security/network-direct-hosts'
import { IDLE_ACTIVITY_BUCKETS } from '../../../../../../shared/security/network-activity-buckets'
import { NETWORK_AGENT_LABELS, NETWORK_PANEL_AGENTS } from './network-monitor-format'

const FRIENDLY_HOSTS: Record<string, string> = {
  'github.com': 'GitHub',
  'api.github.com': 'GitHub',
  'gist.github.com': 'GitHub',
  'codeload.github.com': 'GitHub',
  'registry.npmjs.org': 'npmjs.org'
}

const AGENT_SOURCE_LABELS = new Set([
  'Tavro',
  'Claude',
  'Codex',
  'Grok',
  'Antigravity',
  'DeepSeek',
  'DeepSeek Harness',
  'ZCode',
  'Cursor'
])

export type StableDuration =
  | { kind: 'unknown' }
  | { kind: 'just-now' }
  | { kind: 'minutes'; count: number }
  | { kind: 'hours'; hours: number; minutes: number }
  | { kind: 'days'; days: number; hours: number }

export function stableDuration(since: number | undefined, now: number): StableDuration {
  if (!since || since <= 0 || since > now) {
    return { kind: 'unknown' }
  }
  const elapsed = now - since
  if (elapsed < 60_000) {
    return { kind: 'just-now' }
  }
  const minutesTotal = Math.floor(elapsed / 60_000)
  if (minutesTotal < 60) {
    return { kind: 'minutes', count: minutesTotal }
  }
  const hoursTotal = Math.floor(minutesTotal / 60)
  if (hoursTotal < 24) {
    return { kind: 'hours', hours: hoursTotal, minutes: minutesTotal % 60 }
  }
  const days = Math.floor(hoursTotal / 24)
  return { kind: 'days', days, hours: hoursTotal % 24 }
}

export function egressStatusOf(
  egress: { status?: NetworkEgressStatus } | null
): NetworkEgressStatus {
  if (!egress) {
    return 'offline'
  }
  return egress.status ?? 'normal'
}

export function friendlyServiceName(domain: string): string {
  const host = domain.trim().toLowerCase().replace(/\.$/, '')
  return FRIENDLY_HOSTS[host] ?? domain
}

export function isGitHubService(domain: string): boolean {
  return friendlyServiceName(domain) === 'GitHub'
}

function idleAgent(agent: NetworkMonitorAgentId): NetworkAgentMetrics {
  return {
    agent,
    bytesTotal: 0,
    blockedCount: 0,
    directCount: 0,
    healthSegments: 0,
    latencyMs: null,
    activityBuckets: IDLE_ACTIVITY_BUCKETS,
    routeMode: agent === 'tavro' ? 'self-ip' : 'idle'
  }
}

/** Fixed roster from the reference panel. Missing rows stay visible and idle. */
export function presentNetworkAgents(
  agents: readonly NetworkAgentMetrics[]
): NetworkAgentMetrics[] {
  const byId = new Map(agents.map((entry) => [entry.agent, entry]))
  return NETWORK_PANEL_AGENTS.map((agent) => byId.get(agent) ?? idleAgent(agent))
}

export function agentRouteMode(entry: NetworkAgentMetrics): NetworkRouteMode {
  if (entry.routeMode) {
    return entry.routeMode
  }
  if (entry.agent === 'tavro') {
    return 'self-ip'
  }
  return entry.bytesTotal > 0 ? 'direct' : 'idle'
}

export function agentSubtitleKind(entry: NetworkAgentMetrics): 'own-ip' | 'offline' | 'bytes' {
  const route = agentRouteMode(entry)
  if (route === 'self-ip') {
    return 'own-ip'
  }
  if (entry.bytesTotal > 0) {
    return 'bytes'
  }
  return 'offline'
}

export function connectionNaturallyDirect(connection: NetworkRecentConnection): boolean {
  return connection.isNaturallyDirect === true || isNaturallyDirectHost(connection.domain)
}

export function connectionOpenedBy(connection: NetworkRecentConnection): string {
  const source = connection.sourceLabel?.trim()
  if (source) {
    return source
  }
  return NETWORK_AGENT_LABELS[connection.agent]
}

const BADGE_AGENTS = new Set<NetworkMonitorAgentId>([
  'claude',
  'codex',
  'grok',
  'antigravity',
  'deepseek',
  'zcode'
])

export function connectionBadgeAgent(
  connection: NetworkRecentConnection
): NetworkMonitorAgentId | null {
  if (!BADGE_AGENTS.has(connection.agent) || connectionNaturallyDirect(connection)) {
    return null
  }
  const source = connection.sourceLabel?.trim()
  if (source && !AGENT_SOURCE_LABELS.has(source)) {
    return null
  }
  return connection.agent
}

export function activityOf(buckets: readonly number[] | undefined): readonly number[] {
  if (buckets && buckets.length === IDLE_ACTIVITY_BUCKETS.length) {
    return buckets
  }
  return IDLE_ACTIVITY_BUCKETS
}
