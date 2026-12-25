import { isIP } from 'node:net'
import type {
  NetworkConnectionStatus,
  NetworkEgress,
  NetworkMonitorAgentId,
  NetworkMonitorSnapshot,
  NetworkRecentConnection,
  NetworkTrafficEvent
} from '../../../shared/security/network-monitor-types'
import {
  activitySampleKey,
  decorateAgent,
  decorateConnection,
  healthSegmentsFor,
  recordActivitySample,
  type ActivitySample
} from './network-activity'
import { gradeRank } from './network-egress-grade'
import { EgressStabilityTracker, type EgressObserveOptions } from './network-egress-stability'
import { RecentConnectionLedger, recentConnectionKey } from './network-connection-ledger'
import {
  defaultSourceLabel,
  NETWORK_MONITOR_AGENT_ORDER,
  normalizeMonitorAgent
} from './network-monitor-agents'
import { providerForHost } from './provider-domain'

export { NETWORK_MONITOR_AGENT_ORDER, normalizeMonitorAgent }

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

type AgentState = {
  agent: NetworkMonitorAgentId
  bytesTotal: number
  blockedCount: number
  directCount: number
  healthSegments: number
  lastRoute: NetworkConnectionStatus | null
  lastLatencyMs: number | null
  recentEvents: { at: number; healthy: boolean; bytes: number }[]
}

export class NetworkTelemetry {
  private proxyClientName = '系统直连'
  private egress: NetworkEgress | null = null
  private probeLatencyMs: number | null = null
  private readonly stability = new EgressStabilityTracker()
  private readonly agents = new Map<NetworkMonitorAgentId, AgentState>()
  private readonly ledger = new RecentConnectionLedger()
  private readonly connectionSamples = new Map<string, ActivitySample[]>()
  private readonly connectionLatency = new Map<string, number>()
  private totals = { blocked: 0, direct: 0 }
  private updatedAt = 0

  setProxyClientName(name: string): void {
    this.proxyClientName = name
  }

  setEgress(egress: NetworkEgress | null, options?: EgressObserveOptions): void {
    if (typeof options?.probeLatencyMs === 'number' && Number.isFinite(options.probeLatencyMs)) {
      this.probeLatencyMs = Math.max(0, Math.round(options.probeLatencyMs))
    }
    this.egress = this.stability.observe(egress, options)
    const code = (this.egress?.countryCode ?? '').trim().toUpperCase()
    if (!code) {
      return
    }
    // Backfill rows recorded before the first exit probe resolved, so they stop showing `--`.
    this.ledger.backfillCountry(code)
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
        lastRoute: null,
        lastLatencyMs: null,
        recentEvents: []
      }
      this.agents.set(agent, state)
    }
    return state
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
      isNewConnection,
      event.latencyMs,
      event.sourceLabel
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
    this.noteObservation(state, agent, domain, routeType, bytes, undefined, at)
    this.upsertConnection(
      agent,
      domain,
      routeType,
      countryCode,
      at,
      false,
      Math.max(0, bytes),
      undefined
    )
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
    incrementConnection: boolean,
    latencyMs: number | null | undefined,
    sourceLabel: string | undefined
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
    this.noteObservation(state, agent, domain, routeType, bytes, latencyMs, at)
    this.upsertConnection(
      agent,
      domain,
      routeType,
      countryCode,
      at,
      incrementConnection,
      Math.max(0, bytes),
      sourceLabel
    )
    this.updatedAt = at
  }

  private noteObservation(
    state: AgentState,
    agent: NetworkMonitorAgentId,
    domain: string,
    routeType: NetworkConnectionStatus,
    bytes: number,
    latencyMs: number | null | undefined,
    at: number
  ): void {
    recordActivitySample({
      state,
      agent,
      domain,
      routeType,
      bytes,
      latencyMs,
      at,
      samples: this.connectionSamples,
      latency: this.connectionLatency,
      healthSegments: (when) =>
        healthSegmentsFor(state, when, this.egress ? gradeRank(this.egress.grade) - 1 : 0)
    })
  }

  private upsertConnection(
    agent: NetworkMonitorAgentId,
    domain: string,
    routeType: NetworkConnectionStatus,
    countryCode: string | undefined,
    at: number,
    increment: boolean,
    bytes: number,
    sourceLabel: string | undefined
  ): void {
    const explicit = (countryCode ?? '').trim().toUpperCase()
    const given = explicit && explicit !== '--' ? explicit : undefined
    const inherited = this.inheritedCountryCode(routeType)
    const keyOf = (code: string | undefined): string =>
      recentConnectionKey(agent, domain, routeType, code)
    const ownKey = keyOf(given ?? inherited)
    // An explicit country only merges rows with the same explicit country or an unset one.
    const candidates = given
      ? [keyOf(given), keyOf(undefined)]
      : [keyOf(inherited), keyOf(undefined)]
    const lookup = [ownKey, ...candidates.filter((key) => key !== ownKey)]
    const existing = lookup.map((key) => this.ledger.get(key)).find(Boolean)
    this.ledger.upsert(
      {
        agent,
        domain,
        routeType,
        countryCode: this.resolveCountryCode(routeType, given, existing),
        count: increment ? (existing?.count ?? 0) + 1 : (existing?.count ?? 0),
        lastSeenAt: at,
        bytesTotal: bytes,
        sourceLabel: sourceLabel?.trim() || existing?.sourceLabel || defaultSourceLabel(agent)
      },
      lookup,
      keyOf(this.resolveCountryCode(routeType, given, existing) || undefined)
    )
  }

  snapshot(now = Date.now()): NetworkMonitorSnapshot {
    const agents = NETWORK_MONITOR_AGENT_ORDER.map((agent) => {
      const state = this.agents.get(agent)
      if (state) {
        state.healthSegments = healthSegmentsFor(
          state,
          now,
          this.egress ? gradeRank(this.egress.grade) - 1 : 0
        )
      }
      return decorateAgent(agent, state, now, this.probeLatencyMs)
    })
    const recentConnections = this.ledger.snapshot().map((row) => {
      const key = activitySampleKey(row.agent, row.domain, row.routeType)
      return decorateConnection(
        row,
        this.connectionSamples.get(key) ?? [],
        this.connectionLatency.get(key) ?? null,
        now
      )
    })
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
