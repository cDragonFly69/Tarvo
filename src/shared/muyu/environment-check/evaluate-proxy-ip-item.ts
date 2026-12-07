/** 复刻自 Muyu `out/shared/muyu/environment-check/evaluate-proxy-ip-item.js`。 */
import {
  isClaudeRestrictedCountry,
  isClaudeRestrictedTimezone,
  normalizeExtendedCountryCode
} from './ai-restricted-regions'
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentRoute,
  MuyuProxyIp
} from './environment-check-types'
import {
  isMainlandChinaCoordinates,
  isMainlandChinaCountry,
  isMainlandChinaTimezone,
  normalizeCountryCode
} from './mainland-china-signals'

export function isUsableProxyIpRegion(proxyIp: MuyuProxyIp | null | undefined): boolean {
  if (!proxyIp) {
    return false
  }
  return (
    !isClaudeRestrictedCountry(proxyIp.countryCode, proxyIp.countryName) &&
    !isClaudeRestrictedTimezone(proxyIp.timezone) &&
    !(proxyIp.coordinates ? isMainlandChinaCoordinates(proxyIp.coordinates) : false)
  )
}

export function evaluateProxyIpItem(
  route: MuyuEnvironmentRoute,
  proxyIp: MuyuProxyIp | null
): MuyuEnvironmentCheckItem {
  if (!proxyIp) {
    const noProxy = route.kind === 'none' && route.takeover
    return {
      id: 'proxy-ip',
      status: noProxy ? 'warn' : 'unavailable',
      mainlandChina: false,
      reason: noProxy ? 'no-proxy' : 'proxy-unreachable',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  const mainlandChina =
    isMainlandChinaCountry(proxyIp.countryCode, proxyIp.countryName) ||
    isMainlandChinaCountry(proxyIp.dnsCountryCode) ||
    isMainlandChinaTimezone(proxyIp.timezone) ||
    (proxyIp.coordinates ? isMainlandChinaCoordinates(proxyIp.coordinates) : false)
  if (mainlandChina) {
    return {
      id: 'proxy-ip',
      status: 'warn',
      mainlandChina: true,
      reason: 'mainland-china',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (
    isClaudeRestrictedCountry(proxyIp.countryCode, proxyIp.countryName) ||
    isClaudeRestrictedCountry(proxyIp.dnsCountryCode) ||
    isClaudeRestrictedTimezone(proxyIp.timezone)
  ) {
    return {
      id: 'proxy-ip',
      status: 'warn',
      mainlandChina: false,
      reason: 'restricted-region',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  const ipCountry = normalizeCountryCode(proxyIp.countryCode)
  if (!ipCountry) {
    return {
      id: 'proxy-ip',
      status: 'unavailable',
      mainlandChina: false,
      reason: 'unavailable',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  const dnsCountry = normalizeExtendedCountryCode(proxyIp.dnsCountryCode)
  if (dnsCountry && dnsCountry !== ipCountry) {
    return {
      id: 'proxy-ip',
      status: 'warn',
      mainlandChina: false,
      reason: 'dns-mismatch',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (proxyIp.hostingKind === 'datacenter') {
    return {
      id: 'proxy-ip',
      status: 'warn',
      mainlandChina: false,
      reason: 'datacenter-ip',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  return {
    id: 'proxy-ip',
    status: 'pass',
    mainlandChina: false,
    reason: 'ok',
    fixKind: null,
    settingsPane: null
  }
}
