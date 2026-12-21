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
const cache = new Map<string, { until: number; exit: ShieldExitSnapshot }>()
export function checkExitDrift(
  previous: ShieldExitSnapshot | undefined,
  current: ShieldExitSnapshot
) {
  return previous && (previous.country !== current.country || previous.asn !== current.asn)
    ? ({ ok: false, code: 'SHIELD_EXIT_DRIFT', current, previous } as const)
    : ({ ok: true, current } as const)
}
export function trustShieldExit(
  binding: ShieldBinding,
  lastExit: ShieldExitSnapshot
): ShieldBinding {
  return { ...binding, lastExit: { ...lastExit } }
}
async function readExit(proxy: string) {
  const key = createHash('sha256').update(proxy).digest('hex')
  const cached = cache.get(key)
  if (cached && cached.until > Date.now()) {
    return { ...cached.exit }
  }
  const response = await nodeProxyFetch(
    'https://ipapi.co/json/',
    { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' },
    { HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: '' }
  )
  if (!response.ok) {
    throw new Error('Shield exit unavailable')
  }
  const { ip, country, asn, org } = await response.json()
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
  const exit: ShieldExitSnapshot = { ip, country, asn, org }
  for (const [id, item] of cache) {
    if (item.until <= Date.now()) {
      cache.delete(id)
    }
  }
  cache.set(key, { until: Date.now() + CACHE_MS, exit })
  return { ...exit }
}
export async function probeShieldExit(proxy: string, previous?: ShieldExitSnapshot) {
  const [exit, dns] = await Promise.all([readExit(proxy), checkSystemDns()])
  return { ...checkExitDrift(previous, exit), dns, ipv6: checkGlobalIpv6() }
}
