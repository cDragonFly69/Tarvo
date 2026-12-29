/** 复刻自 Muyu `out/shared/muyu/environment-check/evaluate-ip-stability-item.js`。 */
import { normalizeExtendedCountryCode } from './ai-restricted-regions'
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentRoute,
  MuyuIpFamily,
  MuyuIpSample,
  MuyuIpStability,
  MuyuIpStabilityMetrics,
  MuyuIpStabilityVerdict,
  MuyuProxyIp
} from './environment-check-types'
import { isMainlandChinaCountry } from './mainland-china-signals'

export const FREQUENT_IP_TRANSITIONS_24H = 3
export const FREQUENT_DISTINCT_IPS_30D = 4
export const STABLE_HOLD_DURATION_MS = 10 * 60_000

export function ipFamilyOf(ip: string): MuyuIpFamily {
  return ip.includes(':') ? 'ipv6' : 'ipv4'
}

function expandIpv6Groups(ip: string): string[] | null {
  const withoutZone = ip.split('%')[0]?.trim().toLowerCase() ?? ''
  if (!withoutZone.includes(':')) {
    return null
  }
  const halves = withoutZone.split('::')
  if (halves.length > 2) {
    return null
  }
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : []
  const right = halves[1] ? halves[1].split(':').filter(Boolean) : []
  const missing = 8 - (left.length + right.length)
  if (missing < 0 || (halves.length === 1 && missing !== 0)) {
    return null
  }
  const groups = [...left, ...Array.from({ length: missing }, () => '0'), ...right]
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) {
    return null
  }
  return groups.map((group) => group.padStart(4, '0'))
}

/** 同一 /24（IPv4）或 /48（IPv6）网段。 */
export function ipsShareSubnet(a: string, b: string): boolean {
  const familyA = ipFamilyOf(a)
  const familyB = ipFamilyOf(b)
  if (familyA !== familyB) {
    return false
  }
  if (familyA === 'ipv4') {
    const partsA = a.trim().split('.')
    const partsB = b.trim().split('.')
    return (
      partsA.length === 4 &&
      partsB.length === 4 &&
      partsA[0] === partsB[0] &&
      partsA[1] === partsB[1] &&
      partsA[2] === partsB[2]
    )
  }
  const groupsA = expandIpv6Groups(a)
  const groupsB = expandIpv6Groups(b)
  return Boolean(
    groupsA &&
    groupsB &&
    groupsA[0] === groupsB[0] &&
    groupsA[1] === groupsB[1] &&
    groupsA[2] === groupsB[2]
  )
}

export type MuyuBurstSummary = {
  distinctIps: number
  distinctCountries: number
  dualStackFlap: boolean
  sameSubnetOnly: boolean
}

export function summarizeBurstSamples(samples: MuyuIpSample[]): MuyuBurstSummary {
  const ips = new Set<string>()
  const countries = new Map<string, string>()
  const families = new Set<MuyuIpFamily>()
  for (const sample of samples) {
    ips.add(sample.ip)
    families.add(sample.family)
    const country = normalizeExtendedCountryCode(sample.countryCode)
    if (country && !countries.has(sample.ip)) {
      countries.set(sample.ip, country)
    }
  }
  const ipList = [...ips]
  const sameSubnetOnly =
    ipList.length >= 2 && ipList.slice(1).every((ip) => ipsShareSubnet(ipList[0]!, ip))
  return {
    distinctIps: ips.size,
    distinctCountries: new Set(countries.values()).size,
    dualStackFlap: families.size >= 2,
    sameSubnetOnly
  }
}

export function classifyIpStabilityVerdict(
  metrics: MuyuIpStabilityMetrics
): MuyuIpStabilityVerdict {
  if (!metrics.currentIp && metrics.burstSampleCount === 0) {
    return 'unavailable'
  }
  if (
    metrics.burstDistinctCountries >= 2 ||
    metrics.countryJumps24h >= 1 ||
    metrics.countryJumps7d >= 2
  ) {
    return 'country-jump'
  }
  if (metrics.dualStackFlap) {
    return 'dual-stack-flap'
  }
  if (metrics.burstDistinctIps >= 2) {
    return 'rotating-ip'
  }
  if (
    metrics.transitions24h >= FREQUENT_IP_TRANSITIONS_24H ||
    metrics.distinctIps30d >= FREQUENT_DISTINCT_IPS_30D
  ) {
    return 'frequent-ip-change'
  }
  if (
    metrics.currentIpSince !== null &&
    metrics.updatedAt - metrics.currentIpSince >= STABLE_HOLD_DURATION_MS
  ) {
    return 'stable'
  }
  return 'monitoring'
}

export function evaluateIpStabilityItem(
  route: MuyuEnvironmentRoute,
  proxyIp: MuyuProxyIp | null,
  ipStability: MuyuIpStability | null
): MuyuEnvironmentCheckItem {
  if (route.kind === 'none' && route.takeover) {
    return {
      id: 'ip-stability',
      status: 'warn',
      mainlandChina: false,
      reason: 'no-proxy',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  const observedCountries = [
    proxyIp?.countryCode,
    ipStability?.currentCountryCode,
    ...(ipStability?.burstSamples ?? []).map((sample) => sample.countryCode)
  ]
  const mainlandChina =
    observedCountries.some((code) => isMainlandChinaCountry(code)) ||
    isMainlandChinaCountry(proxyIp?.countryCode, proxyIp?.countryName)
  if (!ipStability) {
    if (proxyIp?.ip) {
      if (mainlandChina) {
        return {
          id: 'ip-stability',
          status: 'warn',
          mainlandChina: true,
          reason: 'mainland-china',
          fixKind: 'manual',
          settingsPane: 'network'
        }
      }
      return {
        id: 'ip-stability',
        status: 'pass',
        mainlandChina: false,
        reason: 'ok',
        fixKind: null,
        settingsPane: null
      }
    }
    return {
      id: 'ip-stability',
      status: 'unavailable',
      mainlandChina: false,
      reason: 'unavailable',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  switch (ipStability.verdict) {
    case 'unavailable':
      return {
        id: 'ip-stability',
        status: mainlandChina ? 'warn' : 'unavailable',
        mainlandChina,
        reason: mainlandChina ? 'mainland-china' : 'unavailable',
        fixKind: 'manual',
        settingsPane: 'network'
      }
    case 'country-jump':
    case 'dual-stack-flap':
    case 'rotating-ip':
    case 'frequent-ip-change':
      return {
        id: 'ip-stability',
        status: 'warn',
        mainlandChina,
        reason: ipStability.verdict,
        fixKind: 'manual',
        settingsPane: 'network'
      }
    case 'stable':
    case 'monitoring':
      if (mainlandChina) {
        return {
          id: 'ip-stability',
          status: 'warn',
          mainlandChina: true,
          reason: 'mainland-china',
          fixKind: 'manual',
          settingsPane: 'network'
        }
      }
      return {
        id: 'ip-stability',
        status: 'pass',
        mainlandChina: false,
        reason: 'ok',
        fixKind: null,
        settingsPane: null
      }
  }
}
