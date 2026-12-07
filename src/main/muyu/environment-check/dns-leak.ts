/**
 * 复刻 Muyu main bundle 的 DNS 泄漏探测（wmn / Tmn / Emn / Dmn / vmn / ymn）：
 * 先判定 DNS 出口模式的归属（Muyu DoH / 代理软件 / 本地直连），再抓真实递归解析器地区。
 */
import { randomBytes } from 'node:crypto'
import { normalizeExtendedCountryCode } from '../../../shared/muyu/environment-check/ai-restricted-regions'
import type {
  MuyuDnsLeak,
  MuyuDnsLeakMode,
  MuyuDnsResolver,
  MuyuEnvironmentRoute
} from '../../../shared/muyu/environment-check/environment-check-types'
import { readCloudflareTrace, type MuyuTraceResult } from './ip-geo'
import { fetchJson, fetchText } from './http'
import { asRecord, asString } from './time-utils'
import { countryNameToIso2 } from './timezone-tables'

const DNS_LEAK_TIMEOUT_MS = 5_500
const DOH_TRACE_URLS = ['https://cloudflare-dns.com/cdn-cgi/trace']

function dedupeResolvers(resolvers: MuyuDnsResolver[]): MuyuDnsResolver[] {
  const seen = new Set<string>()
  const unique: MuyuDnsResolver[] = []
  for (const resolver of resolvers) {
    const key = `${resolver.ip}|${resolver.countryCode ?? ''}`
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(resolver)
    }
  }
  return unique
}

function parseBashWs(payload: unknown): MuyuDnsResolver[] {
  if (!Array.isArray(payload)) {
    return []
  }
  const resolvers: MuyuDnsResolver[] = []
  for (const entry of payload) {
    const record = asRecord(entry)
    if (!record || record.type !== 'dns') {
      continue
    }
    const ip = asString(record.ip)
    if (!ip) {
      continue
    }
    const countryName = asString(record.country_name)
    const countryCode =
      normalizeExtendedCountryCode(asString(record.country)) ?? countryNameToIso2(countryName)
    resolvers.push({ ip, countryCode, countryName, isp: asString(record.asn) })
  }
  return dedupeResolvers(resolvers)
}

function parseEdnsIpApi(payload: unknown): MuyuDnsResolver[] {
  const record = asRecord(payload)
  if (!record) {
    return []
  }
  const resolvers: MuyuDnsResolver[] = []
  for (const key of ['dns', 'edns']) {
    const entry = asRecord(record[key])
    if (!entry) {
      continue
    }
    const ip = asString(entry.ip)
    if (!ip) {
      continue
    }
    const geo = asString(entry.geo)
    const separator = geo ? geo.indexOf(' - ') : -1
    const countryName = geo ? (separator > 0 ? geo.slice(0, separator).trim() : geo) : null
    const isp = geo && separator > 0 ? geo.slice(separator + 3).trim() || null : null
    resolvers.push({ ip, countryCode: countryNameToIso2(countryName), countryName, isp })
  }
  return dedupeResolvers(resolvers)
}

async function probeBashWs(): Promise<MuyuDnsResolver[]> {
  const id = (await fetchText('https://bash.ws/id', DNS_LEAK_TIMEOUT_MS))?.trim() ?? ''
  if (!/^\d{4,12}$/.test(id)) {
    return []
  }
  await Promise.allSettled([
    fetchText(`https://1.${id}.bash.ws`, DNS_LEAK_TIMEOUT_MS),
    fetchText(`https://2.${id}.bash.ws`, DNS_LEAK_TIMEOUT_MS)
  ])
  const json = await fetchJson(`https://bash.ws/dnsleak/test/${id}?json`, DNS_LEAK_TIMEOUT_MS)
  return json ? parseBashWs(json) : []
}

async function probeEdnsIpApi(): Promise<MuyuDnsResolver[]> {
  const token = randomBytes(12).toString('hex')
  const json = await fetchJson(`http://${token}.edns.ip-api.com/json`, DNS_LEAK_TIMEOUT_MS)
  return json ? parseEdnsIpApi(json) : []
}

async function collectResolvers(): Promise<MuyuDnsResolver[]> {
  try {
    return await Promise.any(
      [probeBashWs, probeEdnsIpApi].map(async (probe) => {
        const resolvers = await probe()
        if (resolvers.length === 0) {
          throw new Error('no-resolvers')
        }
        return resolvers
      })
    )
  } catch {
    return []
  }
}

function classifyDnsMode(
  route: MuyuEnvironmentRoute,
  primaryExitIp: string | null,
  dohTrace: MuyuTraceResult | null
): MuyuDnsLeakMode {
  if (route.kind === 'none') {
    return 'direct'
  }
  if (route.kind === 'tunnel') {
    return 'muyu-doh'
  }
  if (primaryExitIp && dohTrace?.ip && primaryExitIp === dohTrace.ip) {
    return 'muyu-doh'
  }
  return 'proxy-app'
}

export async function resolveDnsLeak(input: {
  route: MuyuEnvironmentRoute
  primaryExitIp: string | null
  dohTrace?: MuyuTraceResult | null
}): Promise<MuyuDnsLeak | null> {
  if (input.route.kind === 'none' && input.route.takeover) {
    return null
  }
  const dohTrace =
    input.dohTrace === undefined ? await readCloudflareTrace(DOH_TRACE_URLS) : input.dohTrace
  const mode = classifyDnsMode(input.route, input.primaryExitIp, dohTrace)
  const resolvers = await collectResolvers()
  return {
    mode,
    dohCountryCode: dohTrace?.countryCode ?? null,
    resolvers
  }
}
