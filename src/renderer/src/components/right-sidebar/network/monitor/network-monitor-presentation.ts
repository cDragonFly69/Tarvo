import type {
  NetworkAgentMetrics,
  NetworkEgress,
  NetworkEgressStatus,
  NetworkMonitorAgentId,
  NetworkMonitorSnapshot,
  NetworkRecentConnection,
  NetworkRouteMode
} from '../../../../../../shared/security/network-monitor-types'
import { isNaturallyDirectHost } from '../../../../../../shared/security/network-direct-hosts'
import { IDLE_ACTIVITY_BUCKETS } from '../../../../../../shared/security/network-activity-buckets'
import {
  extractRootDomain,
  groupConnectionsByRootDomain
} from '../../../../../../shared/security/network-root-domain'
import {
  agentShowsNetworkActivity,
  NETWORK_AGENT_LABELS,
  NETWORK_PANEL_AGENTS,
  observedConnectionsByAgent
} from './network-monitor-format'

export { extractRootDomain, groupConnectionsByRootDomain }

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
  if (FRIENDLY_HOSTS[host]) {
    return FRIENDLY_HOSTS[host]
  }
  const root = extractRootDomain(host)
  if (FRIENDLY_HOSTS[root]) {
    return FRIENDLY_HOSTS[root]
  }
  return root || domain
}

export function formatEgressLocation(egress: NetworkEgress | null): string | null {
  if (!egress) {
    return null
  }
  const city = egress.city?.trim()
  const region = egress.region?.trim()
  const locality =
    city && region && city.toLowerCase() === region.toLowerCase()
      ? city
      : [city, region].filter(Boolean).join(', ')
  if (!locality) {
    return null
  }
  return `${egress.countryName} · ${locality}`
}

export function summaryResponseLatencyMs(snapshot: NetworkMonitorSnapshot): number | null {
  if (typeof snapshot.probeLatencyMs === 'number' && Number.isFinite(snapshot.probeLatencyMs)) {
    return Math.round(snapshot.probeLatencyMs)
  }
  if (
    typeof snapshot.egress?.probeLatencyMs === 'number' &&
    Number.isFinite(snapshot.egress.probeLatencyMs)
  ) {
    return Math.round(snapshot.egress.probeLatencyMs)
  }
  for (const agent of snapshot.agents) {
    if (
      typeof agent.latencyMs === 'number' &&
      Number.isFinite(agent.latencyMs) &&
      agent.latencyMs > 0
    ) {
      return Math.round(agent.latencyMs)
    }
  }
  for (const conn of snapshot.recentConnections) {
    if (
      typeof conn.latencyMs === 'number' &&
      Number.isFinite(conn.latencyMs) &&
      conn.latencyMs > 0
    ) {
      return Math.round(conn.latencyMs)
    }
  }
  return null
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

/** Only panel agents that have produced real network connections, traffic, active buckets, or latency. */
export function presentNetworkAgents(
  agents: readonly NetworkAgentMetrics[],
  connections: readonly NetworkRecentConnection[] = []
): NetworkAgentMetrics[] {
  const byId = new Map(agents.map((entry) => [entry.agent, entry]))
  const observed = observedConnectionsByAgent(connections)
  const connected = new Set(connections.map((connection) => connection.agent))
  const visible: NetworkAgentMetrics[] = []
  for (const agent of NETWORK_PANEL_AGENTS) {
    const entry = byId.get(agent)
    const obs = observed.get(agent)
    if (entry) {
      if (agentShowsNetworkActivity(entry, obs) || connected.has(agent)) {
        visible.push(entry)
      }
      continue
    }
    if (connected.has(agent)) {
      const sample = connections.find((connection) => connection.agent === agent)
      visible.push({
        ...idleAgent(agent),
        bytesTotal: obs?.bytes ?? 0,
        latencyMs: sample?.latencyMs ?? null,
        activityBuckets: sample?.activityBuckets ?? IDLE_ACTIVITY_BUCKETS,
        routeMode:
          agent === 'tavro' ? 'self-ip' : sample?.routeType === 'proxied' ? 'proxied' : 'direct'
      })
    }
  }
  return visible
}

export function agentRouteMode(entry: NetworkAgentMetrics): NetworkRouteMode {
  if (entry.routeMode) {
    return entry.routeMode
  }
  if (entry.agent === 'tavro') {
    return 'self-ip'
  }
  if (entry.bytesTotal > 0 || entry.directCount > 0) {
    return 'direct'
  }
  return 'idle'
}

export function agentSubtitleKind(entry: NetworkAgentMetrics): 'own-ip' | 'bytes' | 'none' {
  const route = agentRouteMode(entry)
  if (route === 'self-ip') {
    return 'own-ip'
  }
  if (entry.bytesTotal > 0) {
    return 'bytes'
  }
  return 'none'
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
