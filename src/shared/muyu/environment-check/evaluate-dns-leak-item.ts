/** 复刻自 Muyu `out/shared/muyu/environment-check/evaluate-dns-leak-item.js`。 */
import { isClaudeRestrictedCountry, normalizeExtendedCountryCode } from './ai-restricted-regions'
import type {
  MuyuDnsLeak,
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentRoute,
  MuyuProxyIp
} from './environment-check-types'
import { isMainlandChinaCountry, normalizeCountryCode } from './mainland-china-signals'

type DnsSignal = { code: string | null; name?: string | null }

export function evaluateDnsLeakItem(
  route: MuyuEnvironmentRoute,
  proxyIp: MuyuProxyIp | null,
  dnsLeak: MuyuDnsLeak | null
): MuyuEnvironmentCheckItem {
  if (route.kind === 'none' && route.takeover) {
    return {
      id: 'dns-leak',
      status: 'warn',
      mainlandChina: false,
      reason: 'no-proxy',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  const signals: DnsSignal[] = [
    ...(dnsLeak?.resolvers ?? []).map((resolver) => ({
      code: resolver.countryCode,
      name: resolver.countryName
    })),
    ...(dnsLeak?.dohCountryCode ? [{ code: dnsLeak.dohCountryCode }] : []),
    ...(proxyIp?.dnsCountryCode ? [{ code: proxyIp.dnsCountryCode }] : [])
  ]
  if (signals.length === 0) {
    return {
      id: 'dns-leak',
      status: 'unavailable',
      mainlandChina: false,
      reason: 'unavailable',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  for (const signal of signals) {
    if (isMainlandChinaCountry(signal.code, signal.name ?? null)) {
      return {
        id: 'dns-leak',
        status: 'warn',
        mainlandChina: true,
        reason: 'mainland-china',
        fixKind: 'manual',
        settingsPane: 'network'
      }
    }
  }
  for (const signal of signals) {
    if (isClaudeRestrictedCountry(signal.code, signal.name ?? null)) {
      return {
        id: 'dns-leak',
        status: 'warn',
        mainlandChina: false,
        reason: 'restricted-region',
        fixKind: 'manual',
        settingsPane: 'network'
      }
    }
  }
  const ipCountry = normalizeCountryCode(proxyIp?.countryCode)
  if (ipCountry) {
    for (const signal of signals) {
      const dnsCountry = normalizeExtendedCountryCode(signal.code)
      if (dnsCountry && dnsCountry !== ipCountry) {
        return {
          id: 'dns-leak',
          status: 'warn',
          mainlandChina: false,
          reason: 'dns-mismatch',
          fixKind: 'manual',
          settingsPane: 'network'
        }
      }
    }
  }
  return {
    id: 'dns-leak',
    status: 'pass',
    mainlandChina: false,
    reason: 'ok',
    fixKind: null,
    settingsPane: null
  }
}
