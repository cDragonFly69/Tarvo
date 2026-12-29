import { reverse as dnsReverse } from 'node:dns/promises'
import { nodeProxyFetch, type NodeProxyFetchOptions } from '../../network/node-proxy-fetch'
import type { LocalProxyCandidate } from '../shield/shield-auto-detect'
import type { EgressSignals } from './network-egress-grade'
import { parseExitPayload } from './network-egress-payload-parser'

export { parseExitPayload }

const EXIT_PROBE_TIMEOUT_MS = 3500
const REGISTRY_SUPPLEMENT_TIMEOUT_MS = 2500
const LATENCY_PROBE_TIMEOUT_MS = 3000
const REVERSE_DNS_TIMEOUT_MS = 400
export const DEFAULT_EGRESS_PROBE_FAMILY = 4 as const
const IPAPI_IS_URL = 'https://api.ipapi.is/'
const EXIT_PROBE_URLS = [
  IPAPI_IS_URL,
  'http://ip-api.com/json/?fields=status,country,countryCode,regionName,city,query,isp,org,as,hosting,proxy,timezone,reverse',
  'https://ipinfo.io/json',
  'https://ipapi.co/json/'
] as const
const LATENCY_PROBE_URLS = [
  'https://www.gstatic.com/generate_204',
  'https://cp.cloudflare.com/generate_204'
] as const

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

async function resolveReverseHostname(ip: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const hosts = await Promise.race([
      dnsReverse(ip),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), REVERSE_DNS_TIMEOUT_MS)
        timer.unref?.()
      })
    ])
    if (Array.isArray(hosts) && typeof hosts[0] === 'string' && hosts[0].trim()) {
      return hosts[0].trim()
    }
    return null
  } catch {
    return null
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

function ipsMismatch(a: string | undefined, b: string | undefined): boolean {
  const left = a?.trim().toLowerCase()
  const right = b?.trim().toLowerCase()
  return Boolean(left && right && left !== right)
}

export function mergeSupplementalRegistrySignals(
  primary: EgressSignals,
  supplement: EgressSignals | null
): EgressSignals {
  if (!supplement || ipsMismatch(primary.ip, supplement.ip)) {
    return primary
  }
  const registeredCountryCode =
    primary.registeredCountryCode ??
    primary.companyCountryCode ??
    primary.asnCountryCode ??
    supplement.countryCode
  const hosting = primary.hosting ?? supplement.hosting
  const proxy = primary.proxy ?? supplement.proxy
  const networkType =
    primary.networkType ??
    (typeof supplement.hosting === 'boolean' ? (supplement.hosting ? 'hosting' : 'isp') : undefined)
  return {
    ...primary,
    ...(registeredCountryCode ? { registeredCountryCode } : {}),
    ...(!primary.isp && supplement.isp ? { isp: supplement.isp } : {}),
    ...(!primary.org && supplement.org ? { org: supplement.org } : {}),
    ...(networkType ? { networkType } : {}),
    ...(typeof hosting === 'boolean' ? { hosting } : {}),
    ...(typeof proxy === 'boolean' ? { proxy } : {})
  }
}

async function probeRegistrySupplement(
  ip: string | undefined,
  proxyUrl: string | null,
  family: 4 | 6
): Promise<EgressSignals | null> {
  const pathSuffix = ip ? `${encodeURIComponent(ip)}` : ''
  const url = `http://ip-api.com/json/${pathSuffix}?fields=status,query,country,countryCode,isp,org,hosting,proxy`
  try {
    const init = {
      signal: AbortSignal.timeout(REGISTRY_SUPPLEMENT_TIMEOUT_MS),
      headers: { accept: 'application/json' }
    }
    const response = await nodeProxyFetch(url, init, proxyUrl ? proxyEnvFor(proxyUrl) : {}, {
      family
    })
    if (!response.ok) {
      return null
    }
    const payload = (await response.json()) as Record<string, unknown>
    const parsed = parseExitPayload(payload)
    if (!parsed || ipsMismatch(ip, parsed.ip)) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

async function probeOnce(
  url: string,
  proxyUrl: string | null,
  family: 4 | 6,
  tunnel?: NodeProxyFetchOptions['tunnel']
): Promise<EgressSignals | null> {
  const startedAt = Date.now()
  try {
    const init = {
      signal: AbortSignal.timeout(EXIT_PROBE_TIMEOUT_MS),
      headers: { accept: 'application/json' }
    }
    const response = await nodeProxyFetch(url, init, proxyUrl ? proxyEnvFor(proxyUrl) : {}, {
      family,
      tunnel
    })
    if (!response.ok) {
      return null
    }
    const dateHeader = proxyUrl && url.startsWith('https:') ? response.headers.get('date') : null
    const parsedDate = dateHeader ? Date.parse(dateHeader) : Number.NaN
    const serverTimeMs = Number.isFinite(parsedDate) ? parsedDate : undefined
    const payload = (await response.json()) as Record<string, unknown>
    const parsed = parseExitPayload(payload)
    if (!parsed) {
      return null
    }
    const latencyMs = Date.now() - startedAt
    const needsRegistrySupplement =
      url === IPAPI_IS_URL &&
      !parsed.registeredCountryCode &&
      !parsed.asnCountryCode &&
      !parsed.companyCountryCode
    const [hostname, supplement] = await Promise.all([
      tunnel || parsed.hostname || !parsed.ip
        ? Promise.resolve(parsed.hostname)
        : resolveReverseHostname(parsed.ip),
      needsRegistrySupplement && !tunnel
        ? probeRegistrySupplement(parsed.ip, proxyUrl, family)
        : Promise.resolve(null)
    ])
    const merged = mergeSupplementalRegistrySignals(parsed, supplement)
    return {
      ...merged,
      ...(hostname !== undefined ? { hostname } : {}),
      ...(Number.isFinite(latencyMs) && latencyMs >= 0 ? { latencyMs: Math.round(latencyMs) } : {}),
      ...(serverTimeMs !== undefined ? { serverTimeMs } : {})
    }
  } catch {
    return null
  }
}

export type EgressProbeOptions = {
  tunnel?: NodeProxyFetchOptions['tunnel']
  /** When true, never fall back to a direct (non-proxied) probe if proxy candidates fail. */
  strictProxy?: boolean
  /** IP family used for outbound probe requests; defaults to IPv4-only (4) to avoid dual-stack jitter. */
  family?: 4 | 6
}

export async function defaultFetchExitSignals(
  candidates: readonly LocalProxyCandidate[],
  options: EgressProbeOptions = {}
): Promise<EgressSignals | null> {
  const family = options.family ?? DEFAULT_EGRESS_PROBE_FAMILY
  const ordered = [...candidates].sort((a, b) => {
    const rank = (value: LocalProxyCandidate) =>
      value.protocol === 'http' ? 0 : value.protocol === 'https' ? 1 : 2
    return rank(a) - rank(b)
  })
  const proxies: (string | null)[] = ordered.map((candidate) => candidateProxyUrl(candidate))
  if (!options.strictProxy) {
    proxies.push(null)
  }
  const tried = new Set<string>()
  for (const proxyUrl of proxies) {
    if (proxyUrl && tried.has(proxyUrl)) {
      continue
    }
    if (proxyUrl) {
      tried.add(proxyUrl)
    }
    for (const url of EXIT_PROBE_URLS) {
      if (options.tunnel && !url.startsWith('https:')) {
        continue
      }
      const signals = await probeOnce(url, proxyUrl, family, options.tunnel)
      if (signals) {
        return signals
      }
    }
  }
  return null
}

async function probeLatencyOnce(
  url: string,
  proxyUrl: string | null,
  family: 4 | 6
): Promise<number | null> {
  const startedAt = Date.now()
  try {
    const init = {
      method: 'HEAD',
      signal: AbortSignal.timeout(LATENCY_PROBE_TIMEOUT_MS)
    }
    const response = await nodeProxyFetch(url, init, proxyUrl ? proxyEnvFor(proxyUrl) : {}, {
      family
    })
    if (response.status !== 204 && !response.ok) {
      return null
    }
    const latencyMs = Date.now() - startedAt
    return Number.isFinite(latencyMs) && latencyMs >= 0 ? Math.max(1, Math.round(latencyMs)) : null
  } catch {
    return null
  }
}

export async function defaultProbeExitLatencyMs(
  candidates: readonly LocalProxyCandidate[],
  options: EgressProbeOptions = {}
): Promise<number | null> {
  const family = options.family ?? DEFAULT_EGRESS_PROBE_FAMILY
  const ordered = [...candidates].sort((a, b) => {
    const rank = (value: LocalProxyCandidate) =>
      value.protocol === 'http' ? 0 : value.protocol === 'https' ? 1 : 2
    return rank(a) - rank(b)
  })
  const proxies: (string | null)[] = ordered.map((candidate) => candidateProxyUrl(candidate))
  if (!options.strictProxy) {
    proxies.push(null)
  }
  const tried = new Set<string>()
  for (const proxyUrl of proxies) {
    if (proxyUrl && tried.has(proxyUrl)) {
      continue
    }
    if (proxyUrl) {
      tried.add(proxyUrl)
    }
    for (const url of LATENCY_PROBE_URLS) {
      const latencyMs = await probeLatencyOnce(url, proxyUrl, family)
      if (latencyMs !== null) {
        return latencyMs
      }
    }
  }
  return null
}
