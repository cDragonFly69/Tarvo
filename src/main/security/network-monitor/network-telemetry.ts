import type {
  NetworkConnectionStatus,
  NetworkEgress,
  NetworkMonitorAgentId,
  NetworkMonitorSnapshot,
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
import { isBareAddressDomain } from './network-bare-address'
import { DownloadRateTracker, resolveDownloadBytes } from './network-download-rate'
import { gradeRank } from './network-egress-grade'
import { EgressStabilityTracker, type EgressObserveOptions } from './network-egress-stability'
import { RecentConnectionLedger, recentConnectionKey } from './network-connection-ledger'
import {
  defaultSourceLabel,
  NETWORK_MONITOR_AGENT_ORDER,
  normalizeMonitorAgent
} from './network-monitor-agents'
import { providerForHost } from './provider-domain'

export { isBareAddressDomain, NETWORK_MONITOR_AGENT_ORDER, normalizeMonitorAgent }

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
  private proxyAppName: string | undefined
  private proxyAppIconDataUrl: string | undefined
  private egress: NetworkEgress | null = null
  private probeLatencyMs: number | null = null
  private readonly stability = new EgressStabilityTracker()
  private readonly agents = new Map<NetworkMonitorAgentId, AgentState>()
  private readonly ledger = new RecentConnectionLedger()
  private readonly connectionSamples = new Map<string, ActivitySample[]>()
  private readonly connectionLatency = new Map<string, number>()
  private readonly downloadRate = new DownloadRateTracker()
  private totals = { blocked: 0, direct: 0 }
  private updatedAt = 0

  constructor(options?: { stabilityStoragePath?: string }) {
    this.setStabilityStoragePath(options?.stabilityStoragePath ?? '')
  }

  setProxyClientName(name: string): void {
    this.proxyClientName = name
  }

  setProxyApp(info: { proxyAppName?: string; proxyAppIconDataUrl?: string }): void {
    this.proxyAppName = info.proxyAppName?.trim() || undefined
    this.proxyAppIconDataUrl = info.proxyAppIconDataUrl || undefined
  }

  setStabilityStoragePath(storagePath: string): void {
    void this.stability.attachStoragePath(storagePath, (restate) => {
      this.egress = restate(this.egress)
    })
  }

  setEgress(egress: NetworkEgress | null, options?: EgressObserveOptions): void {
    if (typeof options?.probeLatencyMs === 'number' && Number.isFinite(options.probeLatencyMs)) {
      this.probeLatencyMs = Math.max(0, Math.round(options.probeLatencyMs))
    }
    this.egress = this.stability.observe(egress, options)
    const code = (this.egress?.countryCode ?? '').trim().toUpperCase()
    if (code) {
      this.ledger.backfillCountry(code)
    }
  }

  setProbeLatencyMs(latencyMs: number, now = Date.now()): void {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) {
      return
    }
    const rounded = Math.round(latencyMs)
    this.probeLatencyMs = rounded
    this.egress = this.egress ? { ...this.egress, probeLatencyMs: rounded } : null
    this.updatedAt = Math.max(this.updatedAt, now)
  }

  private resolveAgent(agentInput: string | undefined, domain: string): NetworkMonitorAgentId {
    const tagged = normalizeMonitorAgent(agentInput)
    return tagged === 'other' ? (providerForHost(domain) ?? 'other') : tagged
  }

  private cleanCountry(value?: string): string {
    const normalized = (value ?? '').trim().toUpperCase()
    return normalized && normalized !== '--' ? normalized : ''
  }

  private inheritedCountryCode(routeType: NetworkConnectionStatus): string | undefined {
    return routeType === 'blocked'
      ? undefined
      : this.cleanCountry(this.egress?.countryCode) || undefined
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
    this.downloadRate.record(
      resolveDownloadBytes(event.routeType, event.bytes ?? 0, event.bytesReceived),
      at
    )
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
    at: number,
    latencyMs?: number | null,
    bytesReceived?: number
  ): NetworkMonitorAgentId {
    const domain = domainInput.trim().toLowerCase()
    const agent = this.resolveAgent(agentInput, domain)
    if (!domain || isBareAddressDomain(domain)) {
      return agent
    }
    const state = this.ensureAgent(agent)
    state.bytesTotal += Math.max(0, bytes)
    this.downloadRate.record(resolveDownloadBytes(routeType, bytes, bytesReceived), at)
    this.noteObservation(state, agent, domain, routeType, bytes, latencyMs, at)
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
    const given = this.cleanCountry(countryCode) || undefined
    const inherited = this.inheritedCountryCode(routeType)
    const keyOf = (code: string | undefined): string =>
      recentConnectionKey(agent, domain, routeType, code)
    const ownKey = keyOf(given ?? inherited)
    const fallbackKey = keyOf(undefined)
    const lookup = ownKey === fallbackKey ? [ownKey] : [ownKey, fallbackKey]
    const existing = lookup.map((key) => this.ledger.get(key)).find(Boolean)
    const resolvedCountry =
      this.cleanCountry(given) || this.cleanCountry(existing?.countryCode) || inherited || ''
    this.ledger.upsert(
      {
        agent,
        domain,
        routeType,
        countryCode: resolvedCountry,
        count: increment ? (existing?.count ?? 0) + 1 : (existing?.count ?? 0),
        lastSeenAt: at,
        bytesTotal: bytes,
        sourceLabel: sourceLabel?.trim() || existing?.sourceLabel || defaultSourceLabel(agent)
      },
      lookup,
      keyOf(resolvedCountry || undefined)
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
      ...(this.proxyAppName ? { proxyAppName: this.proxyAppName } : {}),
      ...(this.proxyAppIconDataUrl ? { proxyAppIconDataUrl: this.proxyAppIconDataUrl } : {}),
      egress: this.egress,
      totals: { ...this.totals },
      agents,
      recentConnections,
      downloadBytesPerSec: this.downloadRate.bytesPerSec(now),
      activitySampledAt: now,
      probeLatencyMs: this.probeLatencyMs,
      updatedAt: this.updatedAt
    }
  }
}
