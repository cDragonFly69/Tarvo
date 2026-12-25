import type {
  NetworkMonitorAgentId,
  NetworkMonitorLiveEvent,
  NetworkMonitorSnapshot,
  NetworkTrafficEvent
} from '../../../shared/security/network-monitor-types'
import { detectLocalProxyCandidates, type LocalProxyCandidate } from '../shield/shield-auto-detect'
import {
  getManagedNetworkIfConfigured,
  isManagedNetworkProtectionActive
} from '../../network/managed/network-desktop'
import { buildNetworkEgress, type EgressSignals } from './network-egress-grade'
import {
  defaultFetchExitSignals,
  defaultProbeExitLatencyMs,
  type EgressProbeOptions
} from './network-egress-probe'
import { NetworkTelemetry } from './network-telemetry'
import { listProxyClientProcessNames, resolveProxyClientName } from './proxy-client-detect'

const PUSH_INTERVAL_MS = 600
const DEFAULT_LATENCY_PROBE_INTERVAL_MS = 5000

type MonitorDeps = {
  listProcessNames?: () => Promise<string[]>
  detectProxyCandidates?: () => Promise<LocalProxyCandidate[]>
  fetchExitSignals?: (
    candidates: readonly LocalProxyCandidate[],
    options?: EgressProbeOptions
  ) => Promise<EgressSignals | null>
  probeExitLatencyMs?: (
    candidates: readonly LocalProxyCandidate[],
    options?: EgressProbeOptions
  ) => Promise<number | null>
  latencyProbeIntervalMs?: number
  now?: () => number
  stabilityStoragePath?: string
}

export const defaultFetchExitSignalsForTests = defaultFetchExitSignals

const EMPTY_DEPS: Required<Omit<MonitorDeps, 'stabilityStoragePath'>> = {
  listProcessNames: () => listProxyClientProcessNames(),
  detectProxyCandidates: () => detectLocalProxyCandidates(),
  fetchExitSignals: defaultFetchExitSignals,
  probeExitLatencyMs: defaultProbeExitLatencyMs,
  latencyProbeIntervalMs: DEFAULT_LATENCY_PROBE_INTERVAL_MS,
  now: () => Date.now()
}

export class NetworkMonitorService {
  private readonly telemetry: NetworkTelemetry
  private readonly deps: Required<Omit<MonitorDeps, 'stabilityStoragePath'>>
  private egressInFlight: Promise<NetworkMonitorSnapshot> | null = null
  private lastProxyCandidates: LocalProxyCandidate[] | null = null
  private pushTimer: ReturnType<typeof setTimeout> | null = null
  private latencyTimer: ReturnType<typeof setInterval> | null = null
  private latencyProbeInFlight = false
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
    if (active) {
      this.startLatencyPolling()
      return
    }
    this.stopLatencyPolling()
    if (this.pushTimer) {
      clearTimeout(this.pushTimer)
      this.pushTimer = null
      this.dirty = false
    }
  }

  private startLatencyPolling(): void {
    if (this.latencyTimer) {
      return
    }
    const intervalMs = Math.max(20, this.deps.latencyProbeIntervalMs)
    this.latencyTimer = setInterval(() => {
      void this.runLatencyProbe()
    }, intervalMs)
    this.latencyTimer.unref?.()
  }

  private stopLatencyPolling(): void {
    if (!this.latencyTimer) {
      return
    }
    clearInterval(this.latencyTimer)
    this.latencyTimer = null
  }

  private async runLatencyProbe(): Promise<void> {
    if (!this.active || this.latencyProbeInFlight) {
      return
    }
    this.latencyProbeInFlight = true
    try {
      const candidates =
        this.lastProxyCandidates ?? (await this.deps.detectProxyCandidates().catch(() => []))
      if (!this.active) {
        return
      }
      this.lastProxyCandidates = candidates
      const strictProxy = isManagedNetworkProtectionActive()
      const probeCandidates = this.withLockedProxyCandidate(candidates, strictProxy)
      const latencyMs = await this.deps
        .probeExitLatencyMs(probeCandidates, { strictProxy })
        .catch(() => null)
      if (!this.active || latencyMs === null) {
        return
      }
      this.telemetry.setProbeLatencyMs(latencyMs, this.deps.now())
      this.emit()
    } finally {
      this.latencyProbeInFlight = false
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
      this.lastProxyCandidates = candidates
      const strictProxy = isManagedNetworkProtectionActive()
      const probeCandidates = this.withLockedProxyCandidate(candidates, strictProxy)
      this.telemetry.setProxyClientName(resolveProxyClientName(processNames, probeCandidates))
      const signals = await this.deps
        .fetchExitSignals(probeCandidates, { strictProxy })
        .catch(() => null)
      this.telemetry.setEgress(signals ? buildNetworkEgress(signals) : null, {
        now: this.deps.now(),
        direct: !strictProxy && probeCandidates.length === 0,
        probeLatencyMs: signals?.latencyMs
      })
    } finally {
      if (this.active) {
        this.emit()
      }
    }
    return this.snapshot()
  }

  private withLockedProxyCandidate(
    candidates: readonly LocalProxyCandidate[],
    strictProxy: boolean
  ): LocalProxyCandidate[] {
    if (!strictProxy) {
      return [...candidates]
    }
    const lockedUrl = getManagedNetworkIfConfigured()?.settingsSnapshot().settings.proxyUrl?.trim()
    if (!lockedUrl) {
      return [...candidates]
    }
    try {
      const parsed = new URL(lockedUrl)
      const protocol =
        parsed.protocol === 'https:'
          ? 'https'
          : parsed.protocol === 'socks5:' || parsed.protocol === 'socks5h:'
            ? 'socks5'
            : 'http'
      const port = Number(parsed.port || (protocol === 'https' ? 443 : 80))
      const host = parsed.hostname.replace(/^\[|\]$/g, '')
      const locked: LocalProxyCandidate = { host, port, protocol, source: 'env' }
      return [
        locked,
        ...candidates.filter(
          (item) => !(item.host === host && item.port === port && item.protocol === protocol)
        )
      ]
    } catch {
      return [...candidates]
    }
  }
}
