import type {
  NetworkMonitorAgentId,
  NetworkMonitorLiveEvent,
  NetworkMonitorSnapshot,
  NetworkTrafficEvent
} from '../../../shared/security/network-monitor-types'
import { detectLocalProxyCandidates, type LocalProxyCandidate } from '../shield/shield-auto-detect'
import { buildNetworkEgress, type EgressSignals } from './network-egress-grade'
import { defaultFetchExitSignals } from './network-egress-probe'
import { NetworkTelemetry } from './network-telemetry'
import { listProxyClientProcessNames, resolveProxyClientName } from './proxy-client-detect'

const PUSH_INTERVAL_MS = 600

type MonitorDeps = {
  listProcessNames?: () => Promise<string[]>
  detectProxyCandidates?: () => Promise<LocalProxyCandidate[]>
  fetchExitSignals?: (candidates: readonly LocalProxyCandidate[]) => Promise<EgressSignals | null>
  now?: () => number
  stabilityStoragePath?: string
}

export const defaultFetchExitSignalsForTests = defaultFetchExitSignals

const EMPTY_DEPS: Required<Omit<MonitorDeps, 'stabilityStoragePath'>> = {
  listProcessNames: () => listProxyClientProcessNames(),
  detectProxyCandidates: () => detectLocalProxyCandidates(),
  fetchExitSignals: defaultFetchExitSignals,
  now: () => Date.now()
}

export class NetworkMonitorService {
  private readonly telemetry: NetworkTelemetry
  private readonly deps: Required<Omit<MonitorDeps, 'stabilityStoragePath'>>
  private egressInFlight: Promise<NetworkMonitorSnapshot> | null = null
  private pushTimer: ReturnType<typeof setTimeout> | null = null
  private lastPushAt = 0
  private active = false
  private dirty = false
  private readonly listeners = new Set<(snapshot: NetworkMonitorSnapshot) => void>()
  private readonly liveListeners = new Set<(event: NetworkMonitorLiveEvent) => void>()
  private liveSequence = 0

  constructor(deps: MonitorDeps = {}) {
    const { stabilityStoragePath, ...rest } = deps
    this.deps = { ...EMPTY_DEPS, ...rest }
    this.telemetry = new NetworkTelemetry({ stabilityStoragePath })
  }

  subscribe(listener: (snapshot: NetworkMonitorSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  subscribeLive(listener: (event: NetworkMonitorLiveEvent) => void): () => void {
    this.liveListeners.add(listener)
    return () => this.liveListeners.delete(listener)
  }

  private emitLive(event: NetworkMonitorLiveEvent): void {
    for (const listener of this.liveListeners) {
      listener(event)
    }
  }

  private emit(): void {
    const snapshot = this.snapshot()
    for (const listener of this.listeners) {
      listener(snapshot)
    }
  }

  recordActivity(
    agent: string,
    domain: string,
    routeType: 'direct' | 'proxied' | 'blocked' = 'direct',
    bytes = 0
  ): void {
    this.recordTraffic({ agent, domain, routeType, bytes })
  }

  recordTraffic(event: NetworkTrafficEvent): void {
    const at = event.at ?? this.deps.now()
    this.telemetry.record(event)
    this.emitLive({
      id: String(++this.liveSequence),
      agent: event.agent,
      domain: event.domain,
      routeType: event.routeType,
      bytes: Math.max(0, event.bytes ?? 0),
      countryCode: event.countryCode,
      at
    })
    if (!this.active) {
      return
    }
    this.dirty = true
    this.scheduleFlush()
  }

  /** Append a live byte delta to an existing connection without bumping its connection count. */
  recordLiveTrafficBytes(
    event: Omit<NetworkTrafficEvent, 'incrementConnection'>
  ): NetworkMonitorAgentId {
    const at = event.at ?? this.deps.now()
    const bytes = Math.max(0, event.bytes ?? 0)
    const agent: NetworkMonitorAgentId = this.telemetry.recordLiveBytes(
      event.agent,
      event.domain,
      event.routeType,
      bytes,
      event.countryCode,
      at,
      event.latencyMs,
      event.bytesReceived
    )
    this.emitLive({
      id: String(++this.liveSequence),
      agent: event.agent,
      domain: event.domain,
      routeType: event.routeType,
      bytes,
      countryCode: event.countryCode,
      at
    })
    if (this.active) {
      this.dirty = true
      this.scheduleFlush()
    }
    return agent
  }

  private scheduleFlush(): void {
    if (this.pushTimer) {
      return
    }
    const elapsed = this.deps.now() - this.lastPushAt
    const delay = Math.max(0, PUSH_INTERVAL_MS - elapsed)
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null
      if (!this.active || !this.dirty) {
        return
      }
      this.dirty = false
      this.lastPushAt = this.deps.now()
      this.emit()
    }, delay)
    this.pushTimer.unref?.()
  }

  setActive(active: boolean): void {
    this.active = active
    if (!active && this.pushTimer) {
      clearTimeout(this.pushTimer)
      this.pushTimer = null
      this.dirty = false
    }
  }

  setStabilityStoragePath(storagePath: string): void {
    this.telemetry.setStabilityStoragePath(storagePath)
  }

  snapshot(): NetworkMonitorSnapshot {
    return this.telemetry.snapshot(this.deps.now())
  }

  async refresh(): Promise<NetworkMonitorSnapshot> {
    await this.refreshEgress()
    return this.snapshot()
  }

  getSnapshot(): NetworkMonitorSnapshot {
    return this.snapshot()
  }

  async refreshEgress(): Promise<NetworkMonitorSnapshot> {
    if (this.egressInFlight) {
      return this.egressInFlight
    }
    const task = this.doRefreshEgress().finally(() => {
      if (this.egressInFlight === task) {
        this.egressInFlight = null
      }
    })
    this.egressInFlight = task
    return task
  }

  private async doRefreshEgress(): Promise<NetworkMonitorSnapshot> {
    try {
      const [processNames, candidates] = await Promise.all([
        this.deps.listProcessNames().catch(() => []),
        this.deps.detectProxyCandidates().catch(() => [])
      ])
      this.telemetry.setProxyClientName(resolveProxyClientName(processNames, candidates))
      const signals = await this.deps.fetchExitSignals(candidates).catch(() => null)
      this.telemetry.setEgress(signals ? buildNetworkEgress(signals) : null, {
        now: this.deps.now(),
        direct: candidates.length === 0,
        probeLatencyMs: signals?.latencyMs
      })
    } finally {
      if (this.active) {
        this.emit()
      }
    }
    return this.snapshot()
  }
}
