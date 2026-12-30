import type { ClaudeGuardAlert } from '../../../../../../shared/security/claude-guard-types'
import type { ClaudeProxyGuardState } from '../../../../../../shared/network/managed-network'
import type {
  NetworkAgentMetrics,
  NetworkEgress,
  NetworkEgressStatus,
  NetworkMonitorAgentId,
  NetworkMonitorSnapshot,
  NetworkRecentConnection
} from '../../../../../../shared/security/network-monitor-types'
import { isClaudeTelemetryDomain } from '../../../../../../shared/network/claude-telemetry-hosts'
import { egressStatusOf } from './network-monitor-presentation'

export type NetworkConnectivityState =
  | 'checking'
  | 'connected'
  | 'partial-restricted'
  | 'unavailable'
  | 'direct'
  | 'region-changed'

export type NetworkEgressFreshness = 'live' | 'last-known' | 'none'

export type NetworkActivitySort = 'default' | 'traffic' | 'latency'
export type NetworkActivityFilter = 'all' | 'active' | 'restricted'

export type NetworkAppRestrictionState = 'none' | 'partial' | 'blocked'

export type NetworkSidebarPreferences = {
  showFullIp: boolean
  showLiveCurves: boolean
  sortBy: NetworkActivitySort
  filterBy: NetworkActivityFilter
}

export const DEFAULT_NETWORK_SIDEBAR_PREFERENCES: NetworkSidebarPreferences = {
  showFullIp: true,
  showLiveCurves: true,
  sortBy: 'default',
  filterBy: 'all'
}

const PREFS_STORAGE_KEY = 'tavro.networkSidebar.preferences.v1'

export function loadNetworkSidebarPreferences(): NetworkSidebarPreferences {
  try {
    const raw = window.localStorage?.getItem(PREFS_STORAGE_KEY)
    if (!raw) {
      return DEFAULT_NETWORK_SIDEBAR_PREFERENCES
    }
    const parsed = JSON.parse(raw) as Partial<NetworkSidebarPreferences>
    return {
      showFullIp:
        typeof parsed.showFullIp === 'boolean'
          ? parsed.showFullIp
          : DEFAULT_NETWORK_SIDEBAR_PREFERENCES.showFullIp,
      showLiveCurves:
        typeof parsed.showLiveCurves === 'boolean'
          ? parsed.showLiveCurves
          : DEFAULT_NETWORK_SIDEBAR_PREFERENCES.showLiveCurves,
      sortBy:
        parsed.sortBy === 'traffic' || parsed.sortBy === 'latency' || parsed.sortBy === 'default'
          ? parsed.sortBy
          : DEFAULT_NETWORK_SIDEBAR_PREFERENCES.sortBy,
      filterBy:
        parsed.filterBy === 'active' ||
        parsed.filterBy === 'restricted' ||
        parsed.filterBy === 'all'
          ? parsed.filterBy
          : DEFAULT_NETWORK_SIDEBAR_PREFERENCES.filterBy
    }
  } catch {
    return DEFAULT_NETWORK_SIDEBAR_PREFERENCES
  }
}

export function saveNetworkSidebarPreferences(prefs: NetworkSidebarPreferences): void {
  try {
    window.localStorage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export type DerivedNetworkSidebarState = {
  connectivity: NetworkConnectivityState
  egressStatus: NetworkEgressStatus
  effectiveEgress: NetworkEgress | null
  egressFreshness: NetworkEgressFreshness
  proxyLocked: boolean
  lockedEndpoint: string
  blockedCount: number
  isClaudeBlocked: boolean
  hasBlockedHistory: boolean
  restrictedApps: ReadonlyMap<NetworkMonitorAgentId, NetworkAppRestrictionState>
  restrictedAppIds: readonly NetworkMonitorAgentId[]
  metricsValid: boolean
}

const GLOBAL_UNAVAILABLE_REASONS = new Set([
  'proxy-disconnected',
  'proxy-missing',
  'proxy-stalled',
  'proxy-unreachable'
])

export function deriveNetworkSidebarState(input: {
  snapshot: NetworkMonitorSnapshot
  lastKnownEgress: NetworkEgress | null
  initialLoading: boolean
  strictProxyEnabled: boolean
  strictProxyUrl: string
  proxyGuard: ClaudeProxyGuardState | null
  alerts: readonly ClaudeGuardAlert[]
}): DerivedNetworkSidebarState {
  const {
    snapshot,
    lastKnownEgress,
    initialLoading,
    strictProxyEnabled,
    strictProxyUrl,
    proxyGuard,
    alerts
  } = input

  const egressStatus = egressStatusOf(snapshot.egress)
  const hasLiveEgress = Boolean(snapshot.egress?.ip) && egressStatus !== 'offline'
  const effectiveEgress = hasLiveEgress
    ? snapshot.egress
    : lastKnownEgress?.ip
      ? lastKnownEgress
      : null
  const egressFreshness: NetworkEgressFreshness = hasLiveEgress
    ? 'live'
    : effectiveEgress
      ? 'last-known'
      : 'none'

  const blockedCount = Math.max(
    proxyGuard?.blockedCount ?? 0,
    proxyGuard?.blockedRequestCount ?? 0,
    proxyGuard?.recentBlockedRequests?.length ?? 0,
    snapshot.totals.blocked ?? 0
  )

  // Cumulative blocked count > 0 alone NEVER implies currently blocked.
  const hasActiveProxyStalledAlert = alerts.some((alert) => alert.kind === 'proxy-stalled')
  const isClaudeBlocked = proxyGuard?.blocked ?? hasActiveProxyStalledAlert
  const hasBlockedHistory = blockedCount > 0

  const restrictedApps = new Map<NetworkMonitorAgentId, NetworkAppRestrictionState>()
  if (isClaudeBlocked) {
    restrictedApps.set('claude', 'blocked')
  }

  const recoveredAt = proxyGuard?.recoveredAt
  const isHistoricalBlock = (conn: NetworkRecentConnection): boolean =>
    conn.agent === 'claude' &&
    conn.routeType === 'blocked' &&
    ((!isClaudeBlocked && isClaudeTelemetryDomain(conn.domain)) ||
      (recoveredAt != null && conn.lastSeenAt <= recoveredAt))
  const isServiceBlock = (conn: NetworkRecentConnection): boolean =>
    conn.routeType === 'blocked' && !isHistoricalBlock(conn)

  for (const conn of snapshot.recentConnections) {
    if (isServiceBlock(conn)) {
      if (!restrictedApps.has(conn.agent)) {
        const hasNonBlocked = snapshot.recentConnections.some(
          (other) => other.agent === conn.agent && !isServiceBlock(other)
        )
        restrictedApps.set(conn.agent, hasNonBlocked ? 'partial' : 'blocked')
      }
    }
  }

  // Rows keep showing past blocks; the headline speaks only for an app whose newest non-telemetry request was blocked.
  const newestByApp = new Map<NetworkMonitorAgentId, NetworkRecentConnection>()
  for (const conn of snapshot.recentConnections) {
    if (isHistoricalBlock(conn)) {
      continue
    }
    const newest = newestByApp.get(conn.agent)
    if (!newest || conn.lastSeenAt > newest.lastSeenAt) {
      newestByApp.set(conn.agent, conn)
    }
  }
  const blockedNow = isClaudeBlocked || [...newestByApp.values()].some(isServiceBlock)

  const restrictedAppIds = [...restrictedApps.keys()]

  let connectivity: NetworkConnectivityState
  if (initialLoading && !snapshot.egress && snapshot.updatedAt === 0) {
    connectivity = 'checking'
  } else if (egressStatus === 'offline') {
    connectivity = 'unavailable'
  } else if (egressStatus === 'direct') {
    connectivity = 'direct'
  } else if (
    isClaudeBlocked &&
    proxyGuard?.reason &&
    GLOBAL_UNAVAILABLE_REASONS.has(proxyGuard.reason) &&
    !hasLiveEgress
  ) {
    connectivity = 'unavailable'
  } else if (blockedNow) {
    connectivity = 'partial-restricted'
  } else if (egressStatus === 'region-changed') {
    connectivity = 'region-changed'
  } else {
    connectivity = 'connected'
  }

  const metricsValid =
    connectivity !== 'checking' && connectivity !== 'unavailable' && hasLiveEgress

  return {
    connectivity,
    egressStatus,
    effectiveEgress,
    egressFreshness,
    proxyLocked: strictProxyEnabled,
    lockedEndpoint: strictProxyUrl.trim(),
    blockedCount,
    isClaudeBlocked,
    hasBlockedHistory,
    restrictedApps,
    restrictedAppIds,
    metricsValid
  }
}

export type AppActivityGroup = {
  id: string
  agent: NetworkAgentMetrics
  restriction: NetworkAppRestrictionState
  children: readonly NetworkRecentConnection[]
}

export type ActivityListModel = {
  groups: readonly AppActivityGroup[]
  unattributedConnections: readonly NetworkRecentConnection[]
  totalVisibleCount: number
}

function hasValidLatency(ms: number | null | undefined): ms is number {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0
}

/**
 * Groups connections under their real owning agent without double-counting traffic.
 * Connections whose agent is `other` or not present in `agents` remain standalone
 * unattributed rows—never guessed by domain name.
 */
export function buildActivityListModel(input: {
  agents: readonly NetworkAgentMetrics[]
  connections: readonly NetworkRecentConnection[]
  restrictedApps: ReadonlyMap<NetworkMonitorAgentId, NetworkAppRestrictionState>
  sortBy: NetworkActivitySort
  filterBy: NetworkActivityFilter
  metricsValid: boolean
}): ActivityListModel {
  const { agents, connections, restrictedApps, sortBy, filterBy, metricsValid } = input
  const agentSet = new Set(agents.map((entry) => entry.agent))
  const childrenByAgent = new Map<NetworkMonitorAgentId, NetworkRecentConnection[]>()
  const unattributed: NetworkRecentConnection[] = []

  for (const conn of connections) {
    if (conn.agent !== 'other' && agentSet.has(conn.agent)) {
      const list = childrenByAgent.get(conn.agent)
      if (list) {
        list.push(conn)
      } else {
        childrenByAgent.set(conn.agent, [conn])
      }
    } else {
      unattributed.push(conn)
    }
  }

  let groups: AppActivityGroup[] = agents.map((agent) => ({
    id: `agent:${agent.agent}`,
    agent,
    restriction: restrictedApps.get(agent.agent) ?? 'none',
    children: childrenByAgent.get(agent.agent) ?? []
  }))

  let filteredUnattributed = [...unattributed]

  if (filterBy === 'restricted') {
    groups = groups.filter((group) => group.restriction !== 'none')
    filteredUnattributed = filteredUnattributed.filter((conn) => conn.routeType === 'blocked')
  } else if (filterBy === 'active') {
    groups = groups.filter(
      (group) =>
        group.agent.bytesTotal > 0 ||
        (group.agent.activityBuckets?.some((value) => value > 0) ?? false) ||
        group.children.length > 0
    )
    filteredUnattributed = filteredUnattributed.filter(
      (conn) =>
        (conn.bytesTotal ?? 0) > 0 || (conn.activityBuckets?.some((value) => value > 0) ?? false)
    )
  }

  if (sortBy === 'traffic') {
    groups.sort((a, b) => b.agent.bytesTotal - a.agent.bytesTotal)
    filteredUnattributed.sort((a, b) => (b.bytesTotal ?? 0) - (a.bytesTotal ?? 0))
  } else if (sortBy === 'latency') {
    groups.sort((a, b) => {
      const aLat =
        metricsValid && a.restriction !== 'blocked' && hasValidLatency(a.agent.latencyMs)
          ? a.agent.latencyMs
          : Number.POSITIVE_INFINITY
      const bLat =
        metricsValid && b.restriction !== 'blocked' && hasValidLatency(b.agent.latencyMs)
          ? b.agent.latencyMs
          : Number.POSITIVE_INFINITY
      return aLat - bLat
    })
    filteredUnattributed.sort((a, b) => {
      const aLat =
        metricsValid && a.routeType !== 'blocked' && hasValidLatency(a.latencyMs)
          ? a.latencyMs
          : Number.POSITIVE_INFINITY
      const bLat =
        metricsValid && b.routeType !== 'blocked' && hasValidLatency(b.latencyMs)
          ? b.latencyMs
          : Number.POSITIVE_INFINITY
      return aLat - bLat
    })
  }

  return {
    groups,
    unattributedConnections: filteredUnattributed,
    totalVisibleCount: groups.length + filteredUnattributed.length
  }
}
