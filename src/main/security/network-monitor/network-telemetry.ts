import type {
  NetworkAgentMetrics,
  NetworkConnectionStatus,
  NetworkEgress,
  NetworkMonitorAgentId,
  NetworkMonitorSnapshot,
  NetworkRecentConnection,
  NetworkTrafficEvent
} from '../../../shared/security/network-monitor-types'
import { gradeRank } from './network-egress-grade'

export const NETWORK_MONITOR_AGENT_ORDER: readonly NetworkMonitorAgentId[] = [
  'claude',
  'codex',
  'antigravity',
  'grok',
  'cursor',
  'deepseek',
  'other'
]

const MAX_RECENT_CONNECTIONS = 50
const HEALTH_WINDOW_MS = 5 * 60 * 1000

export function normalizeMonitorAgent(agent: string | undefined): NetworkMonitorAgentId {
  const value = agent?.trim().toLowerCase() ?? ''
  if (value.includes('claude')) {
    return 'claude'
  }
  if (value === 'dsb' || value.includes('deepseek') || value.includes('dsh')) {
    return 'deepseek'
  }
  if (value.includes('codex') || value.includes('openai')) {
    return 'codex'
  }
  if (value.includes('antigravity') || value.includes('gemini')) {
    return 'antigravity'
  }
  if (value.includes('grok') || value.includes('xai')) {
    return 'grok'
  }
  if (value.includes('cursor')) {
    return 'cursor'
  }
  return 'other'
}

type AgentState = NetworkAgentMetrics & { recentEvents: { at: number; healthy: boolean }[] }

export class NetworkTelemetry {
  private proxyClientName = '系统直连'
  private egress: NetworkEgress | null = null
  private readonly agents = new Map<NetworkMonitorAgentId, AgentState>()
  private readonly connections = new Map<string, NetworkRecentConnection>()
  private totals = { blocked: 0, direct: 0 }
  private updatedAt = 0

  setProxyClientName(name: string): void {
    this.proxyClientName = name
  }

  setEgress(egress: NetworkEgress | null): void {
    this.egress = egress
  }

  private ensureAgent(agent: NetworkMonitorAgentId): AgentState {
    let state = this.agents.get(agent)
    if (!state) {
      state = {
        agent,
        bytesTotal: 0,
        blockedCount: 0,
        directCount: 0,
        healthSegments: 0,
        recentEvents: []
      }
      this.agents.set(agent, state)
    }
    return state
  }

  private connectionKey(event: NetworkTrafficEvent, agent: NetworkMonitorAgentId): string {
    return [
      event.domain.toLowerCase(),
      agent,
      event.routeType,
      (event.countryCode ?? '').toUpperCase()
    ].join('|')
  }

  record(event: NetworkTrafficEvent): void {
    const at = event.at ?? Date.now()
    const domain = event.domain.trim().toLowerCase()
    if (!domain) {
      return
    }
    const agent = normalizeMonitorAgent(event.agent)
    const state = this.ensureAgent(agent)
    const routeType: NetworkConnectionStatus = event.routeType
    state.bytesTotal += Math.max(0, event.bytes ?? 0)
    if (routeType === 'blocked') {
      state.blockedCount += 1
      this.totals.blocked += 1
    } else if (routeType === 'direct') {
      state.directCount += 1
      this.totals.direct += 1
    }
    state.recentEvents.push({ at, healthy: routeType !== 'blocked' })
    state.healthSegments = this.computeSegments(state, at)
    const key = this.connectionKey(event, agent)
    const existing = this.connections.get(key)
    const next: NetworkRecentConnection = {
      domain,
      agent,
      routeType,
      countryCode: (event.countryCode ?? this.egress?.countryCode ?? '').toUpperCase(),
      count: (existing?.count ?? 0) + 1,
      lastSeenAt: at
    }
    this.connections.delete(key)
    this.connections.set(key, next)
    while (this.connections.size > MAX_RECENT_CONNECTIONS) {
      const oldest = this.connections.keys().next().value
      if (oldest === undefined) {
        break
      }
      this.connections.delete(oldest)
    }
    this.updatedAt = at
  }

  private computeSegments(state: AgentState, now: number): number {
    const cutoff = now - HEALTH_WINDOW_MS
    state.recentEvents = state.recentEvents.filter((event) => event.at >= cutoff)
    if (state.recentEvents.length === 0 || state.bytesTotal === 0) {
      return 0
    }
    const connected = state.recentEvents.filter((event) => event.healthy).length
    const grade = this.egress ? gradeRank(this.egress.grade) - 1 : 0
    const ratio = Math.max(0, Math.min(1, (connected / state.recentEvents.length) * (grade / 3)))
    return Math.max(1, Math.min(10, Math.round(ratio * 10)))
  }

  snapshot(now = Date.now()): NetworkMonitorSnapshot {
    const agents = NETWORK_MONITOR_AGENT_ORDER.map((agent) => {
      const state = this.agents.get(agent)
      if (!state) {
        return { agent, bytesTotal: 0, blockedCount: 0, directCount: 0, healthSegments: 0 }
      }
      return {
        agent,
        bytesTotal: state.bytesTotal,
        blockedCount: state.blockedCount,
        directCount: state.directCount,
        healthSegments: this.computeSegments(state, now)
      }
    })
    const recentConnections = Array.from(this.connections.values()).sort(
      (a, b) => b.lastSeenAt - a.lastSeenAt
    )
    return {
      proxyClientName: this.proxyClientName,
      egress: this.egress,
      totals: { ...this.totals },
      agents,
      recentConnections,
      updatedAt: this.updatedAt
    }
  }
}
