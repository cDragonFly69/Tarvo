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
const TIMEOUT_MS = 1500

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

async function fetchExit(proxy: string): Promise<DetailedExitInfo> {
  const response = await nodeProxyFetch(
    'https://ipapi.co/json/',
    { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' },
    { HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: '' }
  )
  if (!response.ok) {
    throw new Error('Shield exit unavailable')
  }
  const payload = (await response.json()) as Record<string, unknown>
  const { ip, country, asn, org, city, timezone, isp, hosting, proxy: isProxy } = payload
  if (
    typeof ip !== 'string' ||
    !isIP(ip) ||
    typeof country !== 'string' ||
    !/^[A-Z]{2}$/.test(country) ||
    typeof asn !== 'string' ||
    !/^AS\d+$/.test(asn) ||
    typeof org !== 'string'
  ) {
    throw new Error('Invalid Shield exit')
  }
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
    const [exit, dns] = await Promise.all([readExit(proxy, options), checkSystemDns()])
    return { ...checkExitDrift(previous, exit), dns, ipv6: checkGlobalIpv6() }
  } catch {
    throw new TavroShieldBlockedError(
      'SHIELD_EXIT_PROBE_FAILED',
      '无法验证代理出口，请检查代理连接与出口探测服务。'
    )
  }
}
