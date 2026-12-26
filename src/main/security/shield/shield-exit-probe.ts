import { TavroShieldBlockedError } from './shield-types'
import { isIP } from 'node:net'
import { createHash } from 'node:crypto'
import { nodeProxyFetch } from '../../network/node-proxy-fetch'
import { checkSystemDns, checkGlobalIpv6 } from '../../network/managed/claude-leak-health'
import type {
  ShieldBinding,
  ShieldExitSnapshot
} from '../../../shared/agent-accounts/managed-account-types'

const CACHE_MS = 60000
const TIMEOUT_MS = 4000

const EXIT_PROBE_URLS = [
  'https://ipinfo.io/json',
  'http://ip-api.com/json/?fields=status,countryCode,city,isp,org,as,timezone,hosting,proxy,query',
  'https://ipapi.co/json/'
] as const

export type DetailedExitInfo = ShieldExitSnapshot & {
  city?: string
  timezone?: string
  isp?: string
  hosting?: boolean
  proxy?: boolean
}

type ProbeOptions = {
  provider?: string
  accountId?: string
  nodeId?: string
  forceRefresh?: boolean
}

const cache = new Map<
  string,
  { until: number; endpoint: string; exit: Promise<DetailedExitInfo> }
>()

export function checkExitDrift(
  previous: ShieldExitSnapshot | undefined,
  current: DetailedExitInfo
) {
  // Settings bindings persist an IP and country without an ASN.
  return previous &&
    (previous.country !== current.country ||
      (previous.asn === 'AS0' ? previous.ip !== current.ip : previous.asn !== current.asn))
    ? ({ ok: false, code: 'SHIELD_EXIT_DRIFT', current, previous } as const)
    : ({ ok: true, current } as const)
}

export function trustShieldExit(
  binding: ShieldBinding,
  lastExit: ShieldExitSnapshot
): ShieldBinding {
  return { ...binding, lastExit: { ...lastExit } }
}

function parseAsnAndOrg(payload: Record<string, unknown>): { asn: string; org: string } {
  const rawAsn = typeof payload.asn === 'string' ? payload.asn.trim() : ''
  const rawAs = typeof payload.as === 'string' ? payload.as.trim() : ''
  const rawOrg = typeof payload.org === 'string' ? payload.org.trim() : ''
  const rawIsp = typeof payload.isp === 'string' ? payload.isp.trim() : ''

  if (/^AS\d+$/.test(rawAsn)) {
    return { asn: rawAsn, org: rawOrg || rawIsp || 'Unknown' }
  }
  const asMatch = /^(AS\d+)\s*(.*)$/.exec(rawAs) ?? /^(AS\d+)\s*(.*)$/.exec(rawOrg)
  if (asMatch) {
    return {
      asn: asMatch[1]!,
      org: asMatch[2]?.trim() || rawOrg || rawIsp || 'Unknown'
    }
  }
  return { asn: 'AS0', org: rawOrg || rawIsp || 'Unknown' }
}

function parseExitPayload(payload: Record<string, unknown>): DetailedExitInfo | null {
  if (payload.status === 'fail') {
    return null
  }
  const ip = typeof payload.ip === 'string' ? payload.ip : payload.query
  const country = typeof payload.country === 'string' ? payload.country : payload.countryCode
  if (
    typeof ip !== 'string' ||
    !isIP(ip) ||
    typeof country !== 'string' ||
    !/^[A-Z]{2}$/.test(country)
  ) {
    return null
  }
  const { asn, org } = parseAsnAndOrg(payload)
  const { city, timezone, isp, hosting, proxy: isProxy } = payload
  return {
    ip,
    country,
    asn,
    org,
    ...(typeof city === 'string' && city ? { city } : {}),
    ...(typeof timezone === 'string' && timezone ? { timezone } : {}),
    ...(typeof isp === 'string' && isp ? { isp } : { isp: org }),
    ...(typeof hosting === 'boolean' ? { hosting } : {}),
    ...(typeof isProxy === 'boolean' ? { proxy: isProxy } : {})
  }
}

async function fetchExit(proxy: string): Promise<DetailedExitInfo> {
  for (const url of EXIT_PROBE_URLS) {
    try {
      const response = await nodeProxyFetch(
        url,
        { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' },
        { HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: '' }
      )
      if (!response.ok) {
        continue
      }
      const payload = (await response.json()) as Record<string, unknown>
      const parsed = parseExitPayload(payload)
      if (parsed) {
        return parsed
      }
    } catch {
      continue
    }
  }
  throw new Error('Shield exit unavailable')
}

async function readExit(proxy: string, options: ProbeOptions): Promise<DetailedExitInfo> {
  const key = JSON.stringify([options.provider, options.accountId])
  const endpoint = createHash('sha256')
    .update(JSON.stringify([options.nodeId, proxy]))
    .digest('hex')
  for (const [id, item] of cache) {
    if (item.until <= Date.now()) {
      cache.delete(id)
    }
  }
  const cached = cache.get(key)
  if (!options.forceRefresh && cached?.endpoint === endpoint) {
    return { ...(await cached.exit) }
  }
  const exit = fetchExit(proxy)
  cache.set(key, { until: Date.now() + CACHE_MS, endpoint, exit })
  try {
    return { ...(await exit) }
  } catch (error) {
    if (cache.get(key)?.exit === exit) {
      cache.delete(key)
    }
    throw error
  }
}

export async function probeShieldExit(
  proxy: string,
  previous?: ShieldExitSnapshot,
  options: ProbeOptions = {}
) {
  try {
    const [exit, dns] = await Promise.all([
      readExit(proxy, options),
      checkSystemDns({ forceRefresh: options.forceRefresh })
    ])
    return { ...checkExitDrift(previous, exit), dns, ipv6: checkGlobalIpv6() }
  } catch {
    throw new TavroShieldBlockedError(
      'SHIELD_EXIT_PROBE_FAILED',
      '无法验证代理出口，请检查代理连接与出口探测服务。'
    )
  }
}
