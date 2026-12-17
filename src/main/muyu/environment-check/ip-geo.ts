import { isIP } from 'node:net'
/**
 * 复刻 Muyu main bundle 出口 IP 解析链（rhn / thn / TL / nhn / Hmn / 缓存）：
 * 先走 Cloudflare trace 拿 (ip, loc)，再用 4 家 geo 服务补全细节，结果做 30 分钟 LRU 缓存。
 */
import { normalizeExtendedCountryCode } from '../../../shared/muyu/environment-check/ai-restricted-regions'
import type { MuyuProxyIp } from '../../../shared/muyu/environment-check/environment-check-types'
import { normalizeCountryCode } from '../../../shared/muyu/environment-check/mainland-china-signals'
import { countryNameToIso2 } from './timezone-tables'
import { fetchJson, fetchText, preferFirstResult } from './http'
import { languagesFor, type MuyuTraceResult } from './ip-geo-shared'
import {
  fromIpApiCo,
  fromIpInfo,
  fromIpSb,
  fromIpWhoIs,
  reconcileWithTrace
} from './ip-geo-providers'
import { asString } from './time-utils'

export type { MuyuTraceResult } from './ip-geo-shared'

const CLAUDE_TRACE_URLS = [
  'https://claude.ai/cdn-cgi/trace',
  'https://api.anthropic.com/cdn-cgi/trace'
]
const CLOUDFLARE_TRACE_URLS = ['https://cloudflare.com/cdn-cgi/trace']
const DOH_TRACE_URLS = ['https://cloudflare-dns.com/cdn-cgi/trace']
const TRACE_TIMEOUT_MS = 8_000
const TRACE_PREFER_WAIT_MS = 400
const GEO_TIMEOUT_MS = 8_000
const GEO_PREFER_WAIT_MS = 1_200
const CACHE_TTL_MS = 30 * 60_000
const CACHE_MAX_ENTRIES = 64

const cache = new Map<string, { snapshot: MuyuProxyIp; cachedAt: number }>()

function readCache(key: string, now = Date.now()): MuyuProxyIp | null {
  const entry = cache.get(key)
  if (!entry) {
    return null
  }
  if (now - entry.cachedAt > CACHE_TTL_MS) {
    cache.delete(key)
    return null
  }
  return entry.snapshot
}

function writeCache(key: string, snapshot: MuyuProxyIp, now = Date.now()): void {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) {
      cache.delete(oldest)
    }
  }
  cache.set(key, { snapshot, cachedAt: now })
}

function parseTrace(body: string): MuyuTraceResult | null {
  let ip: string | null = null
  let countryCode: string | null = null
  for (const line of body.split(/\r?\n/)) {
    const index = line.indexOf('=')
    if (index <= 0) {
      continue
    }
    const key = line.slice(0, index).trim()
    const value = line.slice(index + 1).trim()
    if (key === 'ip' && isIP(value)) {
      ip = value
    } else if (key === 'loc' && value && value !== 'XX') {
      countryCode = normalizeExtendedCountryCode(value)
    }
  }
  return ip ? { ip, countryCode } : null
}

async function traceVia(url: string, signal: AbortSignal): Promise<MuyuTraceResult | null> {
  if (signal.aborted) {
    return null
  }
  const body = await fetchText(url, TRACE_TIMEOUT_MS, signal)
  return body ? parseTrace(body) : null
}

export async function readCloudflareTrace(
  urls: string[],
  timeoutMs = TRACE_TIMEOUT_MS,
  preferWaitMs = TRACE_PREFER_WAIT_MS,
  cancellation?: AbortSignal
): Promise<MuyuTraceResult | null> {
  return preferFirstResult(
    urls.map(
      (url) => (signal: AbortSignal) =>
        traceVia(url, cancellation ? AbortSignal.any([signal, cancellation]) : signal)
    ),
    { timeoutMs, preferWaitMs }
  )
}

export type ResolveProxyIpOptions = {
  dohTrace?: MuyuTraceResult | null | Promise<MuyuTraceResult | null>
  trace?: MuyuTraceResult | null
}

type Provider = [
  (ip: string | null) => string,
  (raw: Record<string, unknown>, trace: MuyuTraceResult | null) => MuyuProxyIp | null
]

const PROVIDERS: Provider[] = [
  [(ip) => (ip ? `https://ipwho.is/${ip}?lang=en` : 'https://ipwho.is/?lang=en'), fromIpWhoIs],
  [(ip) => (ip ? `https://ipinfo.io/${ip}/json` : 'https://ipinfo.io/json'), fromIpInfo],
  [(ip) => (ip ? `https://api.ip.sb/geoip/${ip}` : 'https://api.ip.sb/geoip'), fromIpSb],
  [(ip) => (ip ? `https://ipapi.co/${ip}/json/` : 'https://ipapi.co/json/'), fromIpApiCo]
]

/** Muyu rhn()：出口 IP + 所在地（trace 优先，四家 geo 服务竞速补齐）。 */
export async function resolveProxyIp(
  options: ResolveProxyIpOptions = {}
): Promise<MuyuProxyIp | null> {
  const [dohTrace, initial] = await Promise.all([
    options.dohTrace === undefined ? readCloudflareTrace(DOH_TRACE_URLS) : options.dohTrace,
    options.trace === undefined ? readCloudflareTrace(CLAUDE_TRACE_URLS) : options.trace
  ])
  const primary =
    options.trace === undefined && !initial
      ? await readCloudflareTrace(CLOUDFLARE_TRACE_URLS)
      : initial
  const dnsCountryCode = dohTrace?.countryCode ?? null
  const cacheKey = primary ? `${primary.ip}|${primary.countryCode ?? ''}` : null
  if (cacheKey) {
    const cached = readCache(cacheKey)
    if (cached) {
      return dnsCountryCode ? { ...cached, dnsCountryCode } : cached
    }
  }
  const encodedIp = primary ? encodeURIComponent(primary.ip) : null
  const preferCountry = normalizeExtendedCountryCode(primary?.countryCode)
  const details = await preferFirstResult(
    PROVIDERS.map(([buildUrl, parse]) => async (signal) => {
      const raw = await fetchJson(buildUrl(encodedIp), GEO_TIMEOUT_MS, signal)
      return raw ? parse(raw, primary) : null
    }),
    {
      timeoutMs: GEO_TIMEOUT_MS,
      preferWaitMs: GEO_PREFER_WAIT_MS,
      isPreferred: preferCountry
        ? (value: MuyuProxyIp) => normalizeExtendedCountryCode(value.countryCode) === preferCountry
        : undefined
    }
  )
  if (details) {
    const reconciled = reconcileWithTrace(details, primary)
    if (cacheKey) {
      writeCache(cacheKey, reconciled)
    }
    return dnsCountryCode ? { ...reconciled, dnsCountryCode } : reconciled
  }
  if (!primary) {
    return null
  }
  return {
    ip: primary.ip,
    countryCode: primary.countryCode,
    ...(dnsCountryCode ? { dnsCountryCode } : {}),
    countryName: null,
    region: null,
    city: null,
    timezone: null,
    utcOffsetMinutes: null,
    languages: languagesFor(primary.countryCode),
    isp: null,
    hostingKind: 'unknown',
    coordinates: null
  }
}

/** 给单个 IP 反查国家码（IP 稳定性采样用）。 */
export async function lookUpIpCountry(ip: string): Promise<string | null> {
  const raw = await fetchJson(`https://ipwho.is/${encodeURIComponent(ip)}?lang=en`)
  if (!raw || raw.success === false) {
    return null
  }
  return (
    normalizeCountryCode(asString(raw.country_code)) ??
    countryNameToIso2(asString(raw.country)) ??
    null
  )
}
