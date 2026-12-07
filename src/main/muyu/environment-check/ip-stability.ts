/**
 * 复刻 Muyu `f.wt / f.xt / f.yt / f.vt / f._t / f.bt / f.gt / f.Tt` 出口 IP 稳定性存储：
 * 观察值落盘（24h 换 IP 次数、30d 不同 IP 数、24h/7d 跨地区跳变、IPv4/IPv6 抖动），
 * 再由 classifyIpStabilityVerdict 给出结论。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { normalizeExtendedCountryCode } from '../../../shared/muyu/environment-check/ai-restricted-regions'
import {
  classifyIpStabilityVerdict,
  ipFamilyOf,
  summarizeBurstSamples
} from '../../../shared/muyu/environment-check/evaluate-ip-stability-item'
import type {
  MuyuDnsLeak,
  MuyuIpSample,
  MuyuIpStability,
  MuyuIpStabilityState
} from '../../../shared/muyu/environment-check/environment-check-types'

const DAY_MS = 24 * 60 * 60_000
const MAX_OBSERVATIONS = 500

type Observation = {
  ip: string
  countryCode: string | null
  at: number
}

type PersistedState = {
  version: 1
  scope: string
  observations: Observation[]
  burstSamples: MuyuIpSample[]
  lastObservedAt: number | null
  lastDnsLeak: { dnsLeak: MuyuDnsLeak; dnsCountryCode: string | null; at: number } | null
}

export type IpStabilityWarning =
  | 'rotating-ip'
  | 'dual-stack-flap'
  | 'country-jump'
  | 'frequent-ip-change'

function stateRoot(): string {
  return process.env.TAVRO_ENVIRONMENT_CHECK_STATE_DIR?.trim()
    ? process.env.TAVRO_ENVIRONMENT_CHECK_STATE_DIR.trim()
    : join(homedir(), '.tavro', 'environment-check', 'ip-stability')
}

function scopeFile(scope: string): string {
  const safe = scope.replace(/[^a-zA-Z0-9_-]/g, '_')
  return join(stateRoot(), `${safe}.json`)
}

function emptyState(scope: string): PersistedState {
  return {
    version: 1,
    scope,
    observations: [],
    burstSamples: [],
    lastObservedAt: null,
    lastDnsLeak: null
  }
}

const memory = new Map<string, PersistedState>()

async function readState(scope: string): Promise<PersistedState> {
  const cached = memory.get(scope)
  if (cached) {
    return cached
  }
  try {
    const raw = await readFile(scopeFile(scope), 'utf8')
    const parsed = JSON.parse(raw) as Partial<PersistedState>
    if (parsed.version === 1 && Array.isArray(parsed.observations)) {
      const state: PersistedState = {
        version: 1,
        scope,
        observations: parsed.observations.filter(
          (entry): entry is Observation =>
            typeof entry?.ip === 'string' && typeof entry?.at === 'number'
        ),
        burstSamples: Array.isArray(parsed.burstSamples) ? parsed.burstSamples : [],
        lastObservedAt: typeof parsed.lastObservedAt === 'number' ? parsed.lastObservedAt : null,
        lastDnsLeak: parsed.lastDnsLeak ?? null
      }
      memory.set(scope, state)
      return state
    }
  } catch {
    // 首次运行或文件损坏，都从空状态开始。
  }
  const state = emptyState(scope)
  memory.set(scope, state)
  return state
}

async function writeState(state: PersistedState): Promise<void> {
  memory.set(state.scope, state)
  try {
    await mkdir(dirname(scopeFile(state.scope)), { recursive: true })
    await writeFile(scopeFile(state.scope), JSON.stringify(state), 'utf8')
  } catch {
    // 落盘失败不影响本次检测结果。
  }
}

function metricsOf(state: PersistedState, now: number): MuyuIpStability {
  const observations = state.observations
  const dayAgo = now - DAY_MS
  const weekAgo = now - 7 * DAY_MS
  const monthAgo = now - 30 * DAY_MS
  const latest = observations.at(-1) ?? null
  const distinctIps30d = new Set(
    observations.filter((entry) => entry.at >= monthAgo).map((entry) => entry.ip)
  ).size
  const transitions24h = observations.filter((entry, index) => {
    if (entry.at < dayAgo) {
      return false
    }
    const previous = index > 0 ? observations[index - 1] : null
    return previous ? previous.ip !== entry.ip : false
  }).length
  const countriesOf = (since: number): string[] => {
    const codes: string[] = []
    for (const entry of observations) {
      if (entry.at < since) {
        continue
      }
      const code = normalizeExtendedCountryCode(entry.countryCode)
      if (code && codes.at(-1) !== code) {
        codes.push(code)
      }
    }
    return codes
  }
  const countries24h = countriesOf(dayAgo)
  const countries7d = countriesOf(weekAgo)
  const families = new Set(
    observations.filter((entry) => entry.at >= dayAgo).map((entry) => ipFamilyOf(entry.ip))
  )
  const burst = summarizeBurstSamples(state.burstSamples)
  const metrics = {
    currentIp: latest?.ip ?? null,
    currentIpSince: latest ? firstAtFor(state, latest.ip, now) : null,
    currentCountryCode: latest?.countryCode
      ? normalizeExtendedCountryCode(latest.countryCode)
      : null,
    updatedAt: now,
    burstSampleCount: state.burstSamples.length,
    burstDistinctIps: Math.max(burst.distinctIps, 0),
    burstDistinctCountries: burst.distinctCountries,
    transitions24h,
    distinctIps30d,
    countryJumps24h: countries24h.length >= 2 ? countries24h.length - 1 : 0,
    countryJumps7d: countries7d.length >= 2 ? countries7d.length - 1 : 0,
    dualStackFlap: burst.dualStackFlap || families.size >= 2,
    burstSamples: state.burstSamples
  }
  return { ...metrics, verdict: classifyIpStabilityVerdict(metrics) }
}

function firstAtFor(state: PersistedState, ip: string, now: number): number {
  let since = now
  for (let index = state.observations.length - 1; index >= 0; index -= 1) {
    const entry = state.observations[index]!
    if (entry.ip !== ip) {
      break
    }
    since = entry.at
  }
  return since
}

function warningFor(verdict: MuyuIpStability['verdict']): IpStabilityWarning | null {
  switch (verdict) {
    case 'country-jump':
    case 'dual-stack-flap':
    case 'rotating-ip':
    case 'frequent-ip-change':
      return verdict
    default:
      return null
  }
}

export type RecordObservationInput = {
  ip: string
  countryCode: string | null
  source: 'env-check' | 'monitor' | 'active-test'
  scope: string
  now?: number
  onWarning?: (warning: IpStabilityWarning) => void
}

export async function recordIpObservation(input: RecordObservationInput): Promise<MuyuIpStability> {
  const now = input.now ?? Date.now()
  const state = await readState(input.scope)
  const observations = [
    ...state.observations,
    {
      ip: input.ip,
      countryCode: normalizeExtendedCountryCode(input.countryCode),
      at: now
    }
  ].filter((entry) => entry.at >= now - 30 * DAY_MS)
  const trimmed = observations.slice(-MAX_OBSERVATIONS)
  const next: PersistedState = {
    ...state,
    observations: trimmed,
    lastObservedAt: now
  }
  await writeState(next)
  const metrics = metricsOf(next, now)
  const warning = warningFor(metrics.verdict)
  if (warning) {
    input.onWarning?.(warning)
  }
  return metrics
}

export async function recordIpSamples(input: {
  samples: MuyuIpSample[]
  source: 'env-check' | 'active-test'
  scope: string
  onWarning?: (warning: IpStabilityWarning) => void
}): Promise<MuyuIpStability> {
  const now = Date.now()
  const state = await readState(input.scope)
  const latest = input.samples.at(-1) ?? null
  const observations = latest
    ? [...state.observations, { ip: latest.ip, countryCode: latest.countryCode, at: now }].filter(
        (entry) => entry.at >= now - 30 * DAY_MS
      )
    : state.observations
  const next: PersistedState = {
    ...state,
    observations: observations.slice(-MAX_OBSERVATIONS),
    burstSamples: input.samples,
    lastObservedAt: now
  }
  await writeState(next)
  const metrics = metricsOf(next, now)
  const warning = warningFor(metrics.verdict)
  if (warning) {
    input.onWarning?.(warning)
  }
  return metrics
}

export async function readIpStability(scope: string): Promise<MuyuIpStability> {
  const state = await readState(scope)
  return metricsOf(state, Date.now())
}

export async function readIpStabilityState(scope: string): Promise<MuyuIpStabilityState> {
  const state = await readState(scope)
  return { ...metricsOf(state, Date.now()), scope, burstSamples: state.burstSamples }
}

export async function readLastObservedAt(scope: string): Promise<number | null> {
  return (await readState(scope)).lastObservedAt
}

export async function resetIpStability(scope: string): Promise<void> {
  await writeState(emptyState(scope))
}

export async function recordDnsLeak(
  dnsLeak: MuyuDnsLeak | null,
  dnsCountryCode: string | null
): Promise<void> {
  const state = await readState('default')
  await writeState({
    ...state,
    lastDnsLeak: dnsLeak ? { dnsLeak, dnsCountryCode, at: Date.now() } : null
  })
}
