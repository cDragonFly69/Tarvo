import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type {
  NetworkMonitorSnapshot,
  NetworkTrafficEvent
} from '../../../shared/security/network-monitor-types'
import { detectLocalProxyCandidates, type LocalProxyCandidate } from '../shield/shield-auto-detect'
import { buildNetworkEgress, type EgressSignals } from './network-egress-grade'
import { NetworkTelemetry } from './network-telemetry'
import { resolveProxyClientName } from './proxy-client-detect'

const execFileAsync = promisify(execFile)
const PUSH_INTERVAL_MS = 600
const EXIT_PROBE_TIMEOUT_MS = 3500
const EXIT_PROBE_URLS = [
  'https://ipinfo.io/json',
  'http://ip-api.com/json/?fields=status,countryCode,query,isp,org,hosting,proxy',
  'https://ipapi.co/json/'
] as const

type MonitorDeps = {
  listProcessNames?: () => Promise<string[]>
  detectProxyCandidates?: () => Promise<LocalProxyCandidate[]>
  fetchExitSignals?: (candidates: readonly LocalProxyCandidate[]) => Promise<EgressSignals | null>
  now?: () => number
}

async function defaultListProcessNames(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('ps', ['-axo', 'comm='], { timeout: 1500 })
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

async function defaultFetchExitSignals(
  candidates: readonly LocalProxyCandidate[]
): Promise<EgressSignals | null> {
  // Best-effort direct fetch; proxy tunnelling reuses the existing exit probe when a node is bound.
  void candidates
  for (const url of EXIT_PROBE_URLS) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(EXIT_PROBE_TIMEOUT_MS),
        headers: { accept: 'application/json' }
      })
      if (!response.ok) {
        continue
      }
      const payload = (await response.json()) as Record<string, unknown>
      const ip = typeof payload.ip === 'string' ? payload.ip : payload.query
      const countryCode =
        typeof payload.country_code === 'string'
          ? payload.country_code
          : typeof payload.country === 'string' && payload.country.length === 2
            ? payload.country
            : undefined
      if (typeof ip === 'string' && ip && typeof countryCode === 'string') {
        return {
          ip,
          countryCode,
          org: typeof payload.org === 'string' ? payload.org : undefined,
          isp: typeof payload.isp === 'string' ? payload.isp : undefined,
          hosting: typeof payload.hosting === 'boolean' ? payload.hosting : undefined
        }
      }
    } catch {
      continue
    }
  }
  return null
}

const EMPTY_DEPS: Required<MonitorDeps> = {
  listProcessNames: defaultListProcessNames,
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

  constructor(deps: MonitorDeps = {}) {
    this.deps = { ...EMPTY_DEPS, ...deps }
  }

  subscribe(listener: (snapshot: NetworkMonitorSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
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
    routeType: 'direct' | 'proxied' | 'blocked' = 'direct'
  ): void {
    this.recordTraffic({ agent, domain, routeType })
  }

  recordTraffic(event: NetworkTrafficEvent): void {
    this.telemetry.record(event)
    if (!this.active) {
      return
    }
    this.dirty = true
    this.scheduleFlush()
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
