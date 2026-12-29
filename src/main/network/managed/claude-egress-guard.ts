import {
  defaultProbeClaudeEgress,
  evaluateClaudeEgressPolicy,
  normalizeEgressCountry,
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

  constructor(options: ClaudeEgressGuardOptions = {}) {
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

  resetAll(): void {
    this.cache.clear()
    this.inFlight.clear()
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
      .then((raw): ClaudeEgressProbeResult | null => {
        if (!raw) {
          return null
        }
        const normalized: ClaudeEgressProbeResult = {
          ip: normalizeEgressIp(raw.ip),
          country: normalizeEgressCountry(raw.country),
          ...(raw.registeredCountry !== undefined
            ? { registeredCountry: normalizeEgressCountry(raw.registeredCountry) }
            : {}),
          ...(raw.dnsCountry !== undefined
            ? { dnsCountry: normalizeEgressCountry(raw.dnsCountry) }
            : {}),
          ...(raw.exitKind !== undefined ? { exitKind: raw.exitKind } : {}),
          ...(raw.serverTimeMs !== undefined ? { serverTimeMs: raw.serverTimeMs } : {})
        }
        return normalized.ip || normalized.country || normalized.dnsCountry || normalized.exitKind
          ? normalized
          : null
      })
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

  async check(input: {
    proxyUrl: string
    scope?: string
    policy: ClaudeEgressCheckPolicy
    bypassCache?: boolean
  }): Promise<ClaudeEgressDecision> {
    const scope = input.scope ?? 'claude'
    const { claudeIpLockPolicy, claudeDnsConsistencyGuard, claudeDatacenterIpBlock } = input.policy
    if (claudeIpLockPolicy === 'off' && !claudeDnsConsistencyGuard && !claudeDatacenterIpBlock) {
      return { allowed: true, probe: null, baseline: this.getBaseline(scope) }
    }
    const { probe, fromCache } = await this.fetchProbe(
      input.proxyUrl,
      scope,
      input.bypassCache === true
    )
    const key = this.cacheKey(input.proxyUrl, scope)
    const now = this.now()
    const writeCache = (anomaly: boolean): void => {
      if (!fromCache) {
        this.cache.set(key, {
          expiresAt: now + (anomaly ? this.anomalyTtlMs : this.normalTtlMs),
          probe
        })
      }
    }
    if (!probe) {
      writeCache(true)
      return { allowed: true, probe: null, baseline: this.getBaseline(scope) }
    }
    if (!fromCache) {
      this.lastObserved.set(scope, {
        proxyUrl: input.proxyUrl,
        probe: { ...probe },
        observedAt: now
      })
    }
    const baseline = this.baselines.get(scope) ?? null
    const verdict = evaluateClaudeEgressPolicy({ probe, baseline, policy: input.policy })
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
