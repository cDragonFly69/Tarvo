import { isIP } from 'node:net'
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
import { providerForHost } from './provider-domain'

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

/** Internal connectivity / DNS probes (1.1.1.1, 8.8.8.8, 172.217.*) are noise in the list. */
export function isBareAddressDomain(domain: string): boolean {
  let host = domain.trim()
  if (!host) {
    return false
  }
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(host)
  if (bracketed) {
    host = bracketed[1]
  } else if (/^[^:]+:\d+$/.test(host)) {
    host = host.slice(0, host.lastIndexOf(':'))
  }
  if (isIP(host) === 0) {
    return false
  }
  // Loopback is the app's own local IPC/proxy traffic, not an external bare IP probe.
  if (host === '127.0.0.1' || host === '::1' || host === '0:0:0:0:0:0:0:1') {
    return false
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(host)
  return !(mapped && mapped[1] === '127.0.0.1')
}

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
    const code = (egress?.countryCode ?? '').trim().toUpperCase()
    if (!code) {
      return
    }
    // Backfill rows recorded before the first exit probe resolved, so they stop showing `--`.
    for (const [key, connection] of Array.from(this.connections.entries())) {
      if (
        connection.routeType === 'blocked' ||
        (connection.countryCode && connection.countryCode !== '--')
      ) {
        continue
      }
      const nextKey = this.connectionKey(
        connection.agent,
        connection.domain,
        connection.routeType,
        code
      )
      const existing = this.connections.get(nextKey)
      this.connections.delete(key)
      this.connections.set(nextKey, {
        ...connection,
        countryCode: code,
        count: connection.count + (existing ? existing.count : 0),
        lastSeenAt: Math.max(connection.lastSeenAt, existing?.lastSeenAt ?? 0)
      })
    }
  }

  private resolveAgent(agentInput: string | undefined, domain: string): NetworkMonitorAgentId {
    const tagged = normalizeMonitorAgent(agentInput)
    return tagged === 'other' ? (providerForHost(domain) ?? 'other') : tagged
  }

  private inheritedCountryCode(routeType: NetworkConnectionStatus): string | undefined {
    if (routeType === 'blocked') {
      return undefined
    }
    const egressCode = (this.egress?.countryCode ?? '').trim().toUpperCase()
    return egressCode || undefined
  }

  private resolveCountryCode(
    routeType: NetworkConnectionStatus,
    countryCode: string | undefined,
    existing: NetworkRecentConnection | undefined
  ): string {
    const explicit = (countryCode ?? '').trim().toUpperCase()
    if (explicit && explicit !== '--') {
      return explicit
    }
    const inherited = existing?.countryCode?.trim().toUpperCase()
    if (inherited && inherited !== '--') {
      return inherited
    }
    return this.inheritedCountryCode(routeType) ?? ''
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

  private connectionKey(
    agent: NetworkMonitorAgentId,
    domain: string,
    routeType: NetworkConnectionStatus,
    countryCode: string | undefined
  ): string {
    return [domain, agent, routeType, (countryCode ?? '').toUpperCase()].join('|')
  }

  record(event: NetworkTrafficEvent): void {
    const domain = event.domain.trim().toLowerCase()
    if (!domain || isBareAddressDomain(domain)) {
      return
    }
    const at = event.at ?? Date.now()
    const agent = this.resolveAgent(event.agent, domain)
    const isNewConnection = event.incrementConnection !== false
    this.recordConnection(
      agent,
      domain,
      event.routeType,
      event.bytes ?? 0,
      event.countryCode,
      at,
      isNewConnection
    )
  }

  /** Merge live byte chunks into the same connection counter without double counting it. */
  recordLiveBytes(
    agentInput: string,
    domainInput: string,
    routeType: NetworkConnectionStatus,
    bytes: number,
    countryCode: string | undefined,
    at: number
  ): NetworkMonitorAgentId {
    const domain = domainInput.trim().toLowerCase()
    const agent = this.resolveAgent(agentInput, domain)
    if (!domain || isBareAddressDomain(domain)) {
      return agent
    }
    const state = this.ensureAgent(agent)
    state.bytesTotal += Math.max(0, bytes)
    state.recentEvents.push({ at, healthy: routeType !== 'blocked' })
    state.healthSegments = this.computeSegments(state, at)
    this.upsertConnection(agent, domain, routeType, countryCode, at, false)
    this.updatedAt = at
    return agent
  }

  private recordConnection(
    agent: NetworkMonitorAgentId,
    domain: string,
    routeType: NetworkConnectionStatus,
    bytes: number,
    countryCode: string | undefined,
    at: number,
    incrementConnection: boolean
  ): void {
    const state = this.ensureAgent(agent)
    state.bytesTotal += Math.max(0, bytes)
    if (incrementConnection) {
      if (routeType === 'blocked') {
        state.blockedCount += 1
        this.totals.blocked += 1
      } else if (routeType === 'direct') {
        state.directCount += 1
        this.totals.direct += 1
      }
    }
    state.recentEvents.push({ at, healthy: routeType !== 'blocked' })
    state.healthSegments = this.computeSegments(state, at)
    this.upsertConnection(agent, domain, routeType, countryCode, at, incrementConnection)
    this.updatedAt = at
  }

  private upsertConnection(
    agent: NetworkMonitorAgentId,
    domain: string,
    routeType: NetworkConnectionStatus,
    countryCode: string | undefined,
    at: number,
    increment: boolean
  ): void {
    const explicit = (countryCode ?? '').trim().toUpperCase()
    const given = explicit && explicit !== '--' ? explicit : undefined
    const inherited = this.inheritedCountryCode(routeType)
    const keyOf = (code: string | undefined): string =>
      this.connectionKey(agent, domain, routeType, code)
    const ownKey = keyOf(given ?? inherited)
    // An explicit country only merges rows with the same explicit country or an unset one.
    const candidates = given
      ? [keyOf(given), keyOf(undefined)]
      : [keyOf(inherited), keyOf(undefined)]
    const lookup = [ownKey, ...candidates.filter((key) => key !== ownKey)]
    const existing = lookup.map((key) => this.connections.get(key)).find(Boolean)
    const next: NetworkRecentConnection = {
      domain,
      agent,
      routeType,
      countryCode: this.resolveCountryCode(routeType, given, existing),
      count: increment ? (existing?.count ?? 0) + 1 : (existing?.count ?? 0),
      lastSeenAt: at
    }
    const key = this.connectionKey(agent, domain, routeType, next.countryCode || undefined)
    for (const candidate of [key, ...lookup]) {
      this.connections.delete(candidate)
    }
    this.connections.set(key, next)
    while (this.connections.size > MAX_RECENT_CONNECTIONS) {
      const oldest = this.connections.keys().next()
      if (oldest.done) {
        break
      }
      this.connections.delete(oldest.value)
    }
  }

  private computeSegments(state: AgentState, now: number): number {
    const cutoff = now - HEALTH_WINDOW_MS
    state.recentEvents = state.recentEvents.filter((event) => event.at >= cutoff)
    if (state.recentEvents.length === 0 || state.bytesTotal === 0) {
      return 0
    }
    const connected = state.recentEvents.filter((event) => event.healthy).length
    if (connected === 0) {
      return 0
    }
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
