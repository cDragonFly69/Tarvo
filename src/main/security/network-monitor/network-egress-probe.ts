import { nodeProxyFetch } from '../../network/node-proxy-fetch'
import type { LocalProxyCandidate } from '../shield/shield-auto-detect'
import type { EgressSignals } from './network-egress-grade'

const EXIT_PROBE_TIMEOUT_MS = 3500
const EXIT_PROBE_URLS = [
  'http://ip-api.com/json/?fields=status,country,countryCode,regionName,city,query,isp,org,as,hosting,proxy',
  'https://ipinfo.io/json',
  'https://ipapi.co/json/'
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
  const rawOrg = typeof payload.org === 'string' ? payload.org.trim() : undefined
  const rawAs =
    typeof payload.as === 'string'
      ? payload.as.trim()
      : typeof payload.asn === 'string'
        ? payload.asn.trim()
        : undefined
  const asnMatch = /^(AS\d+)\b(?:\s+(.+))?$/i.exec(rawAs ?? rawOrg ?? '')
  const asn = asnMatch ? asnMatch[1]!.toUpperCase() : undefined
  // Strip leading "AS12345 " from ipinfo-style org strings when present.
  const org = rawOrg ? rawOrg.replace(/^AS\d+\s+/i, '').trim() || rawOrg : undefined
  const city = typeof payload.city === 'string' ? payload.city.trim() || undefined : undefined
  const regionRaw =
    typeof payload.regionName === 'string'
      ? payload.regionName
      : typeof payload.region === 'string'
        ? payload.region
        : undefined
  const region = regionRaw?.trim() || undefined
  const isp = typeof payload.isp === 'string' ? payload.isp.trim() || undefined : undefined
  return {
    ip: rawIp,
    countryCode,
    ...(typeof payload.country_name === 'string' ? { countryName: payload.country_name } : {}),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...(org ? { org } : {}),
    ...(isp ? { isp } : {}),
    ...(asn ? { asn } : {}),
    ...(typeof payload.hosting === 'boolean' ? { hosting: payload.hosting } : {}),
    ...(typeof payload.proxy === 'boolean' ? { proxy: payload.proxy } : {})
  }
}

async function probeOnce(url: string, proxyUrl: string | null): Promise<EgressSignals | null> {
  const startedAt = Date.now()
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
    const signals = parseExitPayload(payload)
    if (!signals) {
      return null
    }
    const latencyMs = Date.now() - startedAt
    return {
      ...signals,
      ...(Number.isFinite(latencyMs) && latencyMs >= 0 ? { latencyMs: Math.round(latencyMs) } : {})
    }
  } catch {
    return null
  }
}

export async function defaultFetchExitSignals(
  candidates: readonly LocalProxyCandidate[]
): Promise<EgressSignals | null> {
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
