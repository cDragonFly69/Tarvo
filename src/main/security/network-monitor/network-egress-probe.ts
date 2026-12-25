import { reverse as dnsReverse } from 'node:dns/promises'
import { nodeProxyFetch } from '../../network/node-proxy-fetch'
import type { LocalProxyCandidate } from '../shield/shield-auto-detect'
import type { EgressSignals } from './network-egress-grade'
import { parseExitPayload } from './network-egress-payload-parser'

export { parseExitPayload }

const EXIT_PROBE_TIMEOUT_MS = 3500
const LATENCY_PROBE_TIMEOUT_MS = 3000
const REVERSE_DNS_TIMEOUT_MS = 400
const EXIT_PROBE_URLS = [
  'https://api.ipapi.is/',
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
    const hostname =
      signals.hostname || !signals.ip ? signals.hostname : await resolveReverseHostname(signals.ip)
    return {
      ...signals,
      ...(hostname !== undefined ? { hostname } : {}),
      ...(Number.isFinite(latencyMs) && latencyMs >= 0 ? { latencyMs: Math.round(latencyMs) } : {})
    }
  } catch {
    return null
  }
}

export type EgressProbeOptions = {
  /** When true, never fall back to a direct (non-proxied) probe if proxy candidates fail. */
  strictProxy?: boolean
}

export async function defaultFetchExitSignals(
  candidates: readonly LocalProxyCandidate[],
  options: EgressProbeOptions = {}
): Promise<EgressSignals | null> {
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
      const signals = await probeOnce(url, proxyUrl)
      if (signals) {
        return signals
      }
    }
  }
  return null
}

async function probeLatencyOnce(url: string, proxyUrl: string | null): Promise<number | null> {
  const startedAt = Date.now()
  try {
    const init = {
      method: 'HEAD',
      signal: AbortSignal.timeout(LATENCY_PROBE_TIMEOUT_MS)
    }
    const response = proxyUrl
      ? await nodeProxyFetch(url, init, proxyEnvFor(proxyUrl))
      : await fetch(url, init)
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
      const latencyMs = await probeLatencyOnce(url, proxyUrl)
      if (latencyMs !== null) {
        return latencyMs
      }
    }
  }
  return null
}
