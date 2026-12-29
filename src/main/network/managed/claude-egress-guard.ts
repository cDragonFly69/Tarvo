import {
  defaultProbeClaudeEgress,
  evaluateClaudeEgressPolicy,
  normalizeEgressCountry,
  normalizeEgressProbe,
  normalizeEgressIp,
  type ClaudeEgressBaseline,
  type ClaudeEgressCheckPolicy,
  type ClaudeEgressDecision,
  type ClaudeEgressProbeResult
} from './claude-egress-policy'

export * from './claude-egress-policy'

export const CLAUDE_EGRESS_NORMAL_TTL_MS = 180_000
export const CLAUDE_EGRESS_ANOMALY_TTL_MS = 60_000

export type ClaudeEgressGuardOptions = {
  probeEgress?: (proxyUrl: string, scope: string) => Promise<ClaudeEgressProbeResult | null>
  normalTtlMs?: number
  anomalyTtlMs?: number
  now?: () => number
  requiredStableMs?: number
  shortWindowMs?: number
  longWindowMs?: number
  shortLimit?: number
  longLimit?: number
}

const MINUTE = 60_000

type History = {
  ip: string
  country: string | null
  switches: number[]
  gate?: {
    reason: 'country-jump' | 'frequent-ip-change'
    unstableSince: number
    currentIpStableSince: number | null
  }
}

type CacheEntry = {
  expiresAt: number
  probe: ClaudeEgressProbeResult | null
}

/**
 * Pre-flight egress validator for protected Claude traffic.
 * - Deduplicates concurrent probes per (proxyUrl + scope).
 * - Caches healthy probes for 3 minutes and anomalies/failures for 60 seconds.
 * - Tracks per-scope baseline IP/country and supports explicit user trust promotion.
 */
export class ClaudeEgressGuard {
  private readonly probeEgress: (
    proxyUrl: string,
    scope: string
  ) => Promise<ClaudeEgressProbeResult | null>
  private readonly normalTtlMs: number
  private readonly anomalyTtlMs: number
  private readonly now: () => number

  private readonly cache = new Map<string, CacheEntry>()
  private readonly inFlight = new Map<string, Promise<ClaudeEgressProbeResult | null>>()
  private readonly baselines = new Map<string, ClaudeEgressBaseline>()
  private readonly lastObserved = new Map<
    string,
    { proxyUrl: string; probe: ClaudeEgressProbeResult; observedAt: number }
  >()

  private readonly histories = new Map<string, History>()

  constructor(private readonly options: ClaudeEgressGuardOptions = {}) {
    this.probeEgress = options.probeEgress ?? ((proxyUrl) => defaultProbeClaudeEgress(proxyUrl))
    this.normalTtlMs = options.normalTtlMs ?? CLAUDE_EGRESS_NORMAL_TTL_MS
    this.anomalyTtlMs = options.anomalyTtlMs ?? CLAUDE_EGRESS_ANOMALY_TTL_MS
    this.now = options.now ?? (() => Date.now())
  }

  private cacheKey(proxyUrl: string, scope: string): string {
    return `${proxyUrl}|${scope}`
  }

  getBaseline(scope = 'claude'): ClaudeEgressBaseline | null {
    const entry = this.baselines.get(scope)
    return entry ? { ...entry } : null
  }

  getHealthSignals() {
    const entry = this.lastObserved.get('claude')
    const time = entry?.probe.serverTimeMs
    return {
      datacenter: entry?.probe.exitKind === 'datacenter',
      serverTimeMs:
        entry && typeof time === 'number' ? time + (this.now() - entry.observedAt) : null
    }
  }

  invalidateCache(): void {
    this.cache.clear()
    this.inFlight.clear()
    this.lastObserved.clear()
  }

  interruptObservation(scope = 'claude'): void {
    const gate = this.histories.get(scope)?.gate
    if (gate) {
      gate.currentIpStableSince = null
    }
  }

  resetAll(): void {
    this.cache.clear()
    this.inFlight.clear()
    this.histories.clear()
    this.baselines.clear()
    this.lastObserved.clear()
  }

  trustCurrentEgress(
    scope = 'claude',
    override?: { ip?: string | null; country?: string | null; proxyUrl?: string | null }
  ): ClaudeEgressBaseline | null {
    const observed = this.lastObserved.get(scope)
    const ip = normalizeEgressIp(override?.ip ?? observed?.probe.ip)
    const country = normalizeEgressCountry(override?.country ?? observed?.probe.country)
    const proxyUrl = override?.proxyUrl ?? observed?.proxyUrl ?? ''
    this.invalidateCache()
    this.histories.delete(scope)
    if (ip) {
      this.histories.set(scope, { ip, country, switches: [] })
    }
    if (!ip && !country) {
      this.baselines.delete(scope)
      return null
    }
    const next: ClaudeEgressBaseline = { ip, country, proxyUrl, recordedAt: this.now() }
    this.baselines.set(scope, next)
    return { ...next }
  }

  private async fetchProbe(
    proxyUrl: string,
    scope: string,
    bypassCache: boolean
  ): Promise<{ probe: ClaudeEgressProbeResult | null; fromCache: boolean }> {
    const key = this.cacheKey(proxyUrl, scope)
    const now = this.now()
    if (!bypassCache) {
      const cached = this.cache.get(key)
      if (cached && now < cached.expiresAt) {
        return { probe: cached.probe ? { ...cached.probe } : null, fromCache: true }
      }
    }
    const existing = this.inFlight.get(key)
    if (existing) {
      const shared = await existing
      return { probe: shared ? { ...shared } : null, fromCache: false }
    }
    const pending = Promise.resolve()
      .then(() => this.probeEgress(proxyUrl, scope))
      .then(normalizeEgressProbe)
      .catch(() => null)
    this.inFlight.set(key, pending)
    try {
      const result = await pending
      return { probe: result ? { ...result } : null, fromCache: false }
    } finally {
      if (this.inFlight.get(key) === pending) {
        this.inFlight.delete(key)
      }
    }
  }

  private observe(scope: string, probe: ClaudeEgressProbeResult, now: number): History['gate'] {
    const { ip, country } = probe
    const history = this.histories.get(scope)
    if (!ip) {
      return history?.gate
    }
    if (!history) {
      this.histories.set(scope, { ip, country, switches: [] })
      return
    }
    if (history.ip === ip) {
      history.country ??= country
      return history.gate
    }
    const {
      shortWindowMs = 10 * MINUTE,
      longWindowMs = 24 * 60 * MINUTE,
      shortLimit = 2,
      longLimit = 3
    } = this.options
    const switches = [...history.switches, now]
      .slice(-Math.max(shortLimit, longLimit))
      .filter((at) => now - at <= Math.max(shortWindowMs, longWindowMs))
    const crossed = country && history.country && country !== history.country
    const frequent =
      switches.filter((at) => now - at <= shortWindowMs).length >= shortLimit ||
      switches.filter((at) => now - at <= longWindowMs).length >= longLimit
    const gate =
      history.gate || crossed || frequent
        ? {
            reason:
              history.gate?.reason ??
              (crossed ? ('country-jump' as const) : ('frequent-ip-change' as const)),
            unstableSince: history.gate?.unstableSince ?? now,
            currentIpStableSince: now
          }
        : undefined
    this.histories.set(scope, { ip, country, switches, gate })
    return gate
  }

  async check(input: {
    proxyUrl: string
    scope?: string
    policy: ClaudeEgressCheckPolicy
    bypassCache?: boolean
    confirmStable?: boolean
  }): Promise<ClaudeEgressDecision> {
    const scope = input.scope ?? 'claude'
    const { claudeIpLockPolicy, claudeDnsConsistencyGuard, claudeDatacenterIpBlock } = input.policy
    if (
      !input.confirmStable &&
      !this.histories.get(scope)?.gate &&
      claudeIpLockPolicy === 'off' &&
      !claudeDnsConsistencyGuard &&
      !claudeDatacenterIpBlock
    ) {
      return { allowed: true, probe: null, baseline: this.getBaseline(scope) }
    }
    const pendingGate = this.histories.get(scope)?.gate
    const requiredStableMs = this.options.requiredStableMs ?? 30 * MINUTE
    const due =
      pendingGate?.currentIpStableSince != null &&
      this.now() - pendingGate.currentIpStableSince >= requiredStableMs
    const { probe: result, fromCache } = await this.fetchProbe(
      input.proxyUrl,
      scope,
      input.bypassCache === true || input.confirmStable === true || due
    )
    const key = this.cacheKey(input.proxyUrl, scope)
    const now = this.now()
    const writeCache = (anomaly: boolean): void => {
      if (!fromCache) {
        this.cache.set(key, {
          expiresAt: now + (anomaly ? this.anomalyTtlMs : this.normalTtlMs),
          probe: result
        })
      }
    }
    const probe = result ?? { ip: null, country: null }
    const gate = fromCache ? this.histories.get(scope)?.gate : this.observe(scope, probe, now)
    if (!result && !gate && !input.confirmStable) {
      writeCache(true)
      return { allowed: true, probe: null, baseline: this.getBaseline(scope) }
    }
    if (!fromCache && result) {
      this.lastObserved.set(scope, {
        proxyUrl: input.proxyUrl,
        probe: { ...probe },
        observedAt: now
      })
    }
    const baseline = this.baselines.get(scope) ?? null
    const recovering = Boolean(gate || input.confirmStable)
    const verdict = evaluateClaudeEgressPolicy({
      probe,
      baseline,
      policy: recovering
        ? { ...input.policy, claudeDnsConsistencyGuard: true, claudeIpLockPolicy: 'off' }
        : input.policy
    })
    if (recovering) {
      const verified = verdict.allowed && probe.ip && probe.country && probe.dnsCountry
      if (gate && !fromCache) {
        gate.currentIpStableSince = verified ? (gate.currentIpStableSince ?? now) : null
      }
      const stableElapsedMs = Math.max(0, now - (gate?.currentIpStableSince ?? now))
      if (!fromCache && verified && (input.confirmStable || stableElapsedMs >= requiredStableMs)) {
        this.trustCurrentEgress(scope, { ...probe, proxyUrl: input.proxyUrl })
        writeCache(false)
        return { allowed: true, probe, baseline: this.getBaseline(scope) }
      }
      writeCache(true)
      return {
        allowed: false,
        reason: !verdict.allowed ? verdict.reason : (gate?.reason ?? 'ip-change'),
        probe,
        detail: {
          previousIp: baseline?.ip,
          previousCountry: baseline?.country,
          baselineAt: baseline?.recordedAt,
          currentIp: probe.ip,
          currentCountry: probe.country,
          dnsCountry: probe.dnsCountry,
          exitKind: probe.exitKind,
          ...(gate && {
            unstableSince: gate.unstableSince,
            currentIpStableSince: gate.currentIpStableSince,
            stableElapsedMs,
            requiredStableMs
          })
        }
      }
    }
    if (!verdict.allowed) {
      writeCache(true)
      return { allowed: false, reason: verdict.reason, detail: verdict.detail, probe }
    }
    if (claudeIpLockPolicy !== 'off' && !baseline && (probe.ip || probe.country)) {
      this.baselines.set(scope, {
        ip: probe.ip,
        country: probe.country,
        proxyUrl: input.proxyUrl,
        recordedAt: now
      })
    }
    writeCache(false)
    return { allowed: true, probe, baseline: this.getBaseline(scope) }
  }
}
