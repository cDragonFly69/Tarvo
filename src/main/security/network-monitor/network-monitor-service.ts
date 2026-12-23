import type {
  NetworkMonitorAgentId,
  NetworkMonitorLiveEvent,
  NetworkMonitorSnapshot,
  NetworkTrafficEvent
} from '../../../shared/security/network-monitor-types'
import { nodeProxyFetch } from '../../network/node-proxy-fetch'
import { detectLocalProxyCandidates, type LocalProxyCandidate } from '../shield/shield-auto-detect'
import { buildNetworkEgress, type EgressSignals } from './network-egress-grade'
import { NetworkTelemetry } from './network-telemetry'
import { listProxyClientProcessNames, resolveProxyClientName } from './proxy-client-detect'

const PUSH_INTERVAL_MS = 600
const EXIT_PROBE_TIMEOUT_MS = 3500
const EXIT_PROBE_URLS = [
  'http://ip-api.com/json/?fields=status,country,countryCode,query,isp,org,hosting,proxy',
  'https://ipinfo.io/json',
  'https://ipapi.co/json/'
] as const

type MonitorDeps = {
  listProcessNames?: () => Promise<string[]>
  detectProxyCandidates?: () => Promise<LocalProxyCandidate[]>
  fetchExitSignals?: (candidates: readonly LocalProxyCandidate[]) => Promise<EgressSignals | null>
  now?: () => number
}

function candidateProxyUrl(candidate: LocalProxyCandidate): string {
  const host = candidate.host.includes(':') ? `[${candidate.host}]` : candidate.host
  const scheme =
    candidate.protocol === 'socks5' ? 'socks5h' : candidate.protocol === 'https' ? 'https' : 'http'
  return `${scheme}://${host}:${candidate.port}`
}

function proxyEnvFor(proxyUrl: string): Record<string, string> {
  return {
    HTTP_PROXY: proxyUrl,
    HTTPS_PROXY: proxyUrl,
    ALL_PROXY: proxyUrl,
    http_proxy: proxyUrl,
    https_proxy: proxyUrl,
    all_proxy: proxyUrl,
    NO_PROXY: '',
    no_proxy: ''
  }
}

function parseExitPayload(payload: Record<string, unknown>): EgressSignals | null {
  if (payload.status === 'fail') {
    return null
  }
  const rawIp =
    typeof payload.ip === 'string'
      ? payload.ip
      : typeof payload.query === 'string'
        ? payload.query
        : undefined
  const countryCodeRaw =
    typeof payload.country_code === 'string'
      ? payload.country_code
      : typeof payload.countryCode === 'string'
        ? payload.countryCode
        : typeof payload.country === 'string'
          ? payload.country
          : undefined
  const countryCode =
    typeof countryCodeRaw === 'string' && /^[A-Za-z]{2}$/.test(countryCodeRaw)
      ? countryCodeRaw.toUpperCase()
      : undefined
  if (!rawIp || !countryCode) {
    return null
  }
  const org =
    typeof payload.org === 'string'
      ? payload.org
      : typeof payload.asn === 'string'
        ? undefined
        : undefined
  return {
    ip: rawIp,
    countryCode,
    ...(typeof payload.country_name === 'string' ? { countryName: payload.country_name } : {}),
    ...(org ? { org } : {}),
    ...(typeof payload.isp === 'string' ? { isp: payload.isp } : {}),
    ...(typeof payload.hosting === 'boolean' ? { hosting: payload.hosting } : {}),
    ...(typeof payload.proxy === 'boolean' ? { proxy: payload.proxy } : {})
  }
}

async function probeOnce(url: string, proxyUrl: string | null): Promise<EgressSignals | null> {
  try {
    const init = {
      signal: AbortSignal.timeout(EXIT_PROBE_TIMEOUT_MS),
      headers: { accept: 'application/json' }
    }
    const response = proxyUrl
      ? await nodeProxyFetch(url, init, proxyEnvFor(proxyUrl))
      : await fetch(url, init)
    if (!response.ok) {
      return null
    }
    const payload = (await response.json()) as Record<string, unknown>
    return parseExitPayload(payload)
  } catch {
    return null
  }
}

async function defaultFetchExitSignals(
  candidates: readonly LocalProxyCandidate[]
): Promise<EgressSignals | null> {
  // Own-machine proxy clients (Clash/Surge/sing-box) share one exit; prefer an HTTP proxy port.
  const ordered = [...candidates].sort((a, b) => {
    const rank = (value: LocalProxyCandidate) =>
      value.protocol === 'http' ? 0 : value.protocol === 'https' ? 1 : 2
    return rank(a) - rank(b)
  })
  const proxies: (string | null)[] = [
    ...ordered.map((candidate) => candidateProxyUrl(candidate)),
    null
  ]
  const tried = new Set<string>()
  for (const proxyUrl of proxies) {
    if (proxyUrl && tried.has(proxyUrl)) {
      continue
    }
    if (proxyUrl) {
      tried.add(proxyUrl)
    }
    for (const url of EXIT_PROBE_URLS) {
      const signals = await probeOnce(url, proxyUrl)
      if (signals) {
        return signals
      }
    }
  }
  return null
}

export const defaultFetchExitSignalsForTests = defaultFetchExitSignals

const EMPTY_DEPS: Required<MonitorDeps> = {
  listProcessNames: () => listProxyClientProcessNames(),
  detectProxyCandidates: () => detectLocalProxyCandidates(),
  fetchExitSignals: defaultFetchExitSignals,
  now: () => Date.now()
}

export class NetworkMonitorService {
  private readonly telemetry = new NetworkTelemetry()
  private readonly deps: Required<MonitorDeps>
  private egressInFlight: Promise<NetworkMonitorSnapshot> | null = null
  private pushTimer: ReturnType<typeof setTimeout> | null = null
  private lastPushAt = 0
  private active = false
  private dirty = false
  private readonly listeners = new Set<(snapshot: NetworkMonitorSnapshot) => void>()
  private readonly liveListeners = new Set<(event: NetworkMonitorLiveEvent) => void>()
  private liveSequence = 0

  constructor(deps: MonitorDeps = {}) {
    this.deps = { ...EMPTY_DEPS, ...deps }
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
      at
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
      if (candidates.length > 0) {
        const signals = await this.deps.fetchExitSignals(candidates).catch(() => null)
        this.telemetry.setEgress(buildNetworkEgress(signals ?? {}))
      } else {
        this.telemetry.setEgress(null)
      }
    } finally {
      if (this.active) {
        this.emit()
      }
    }
    return this.snapshot()
  }
}
