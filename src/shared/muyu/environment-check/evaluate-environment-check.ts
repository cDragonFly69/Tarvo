/**
 * 复刻自 Muyu `out/shared/muyu/environment-check/evaluate-environment-check.js`。
 * 8 项检测的纯函数汇总：代理 IP / IP 稳定性 / DNS 泄漏 / 定位服务 / 时区 / 位置一致性 /
 * 系统语言 / AI 接口连通性。
 */
import { CLOCK_SKEW_WARN_THRESHOLD_MS } from './ai-restricted-regions'
import { systemLanguageMatchesIp, timezonesMatch } from './country-languages'
import { evaluateAiConnectivityItem } from './evaluate-ai-connectivity'
import { evaluateDnsLeakItem } from './evaluate-dns-leak-item'
import { evaluateIpStabilityItem } from './evaluate-ip-stability-item'
import { evaluateProxyIpItem, isUsableProxyIpRegion } from './evaluate-proxy-ip-item'
import type {
  MuyuAiConnectivity,
  MuyuDnsLeak,
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentCheckReason,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentCheckStatus,
  MuyuEnvironmentSettingsPane,
  MuyuEnvironmentFixKind,
  MuyuIpStability,
  MuyuLocalEnvironment,
  MuyuProxyIp,
  MuyuRouteKind
} from './environment-check-types'
import {
  greatCircleDistanceKm,
  isMainlandChinaCoordinates,
  isMainlandChinaCountry,
  isMainlandChinaLocaleTag,
  isMainlandChinaTimezone,
  normalizeCountryCode
} from './mainland-china-signals'

const MAX_SAME_COUNTRY_COORD_DISTANCE_KM = 4_800

function geolocationMismatchesIp(
  local: MuyuLocalEnvironment,
  proxyIp: MuyuProxyIp | null
): boolean {
  const ipCountry = normalizeCountryCode(proxyIp?.countryCode)
  const geoCountry = normalizeCountryCode(local.geolocationCountryCode)
  if (geoCountry && ipCountry) {
    return geoCountry !== ipCountry
  }
  if (local.geolocationCoordinates && proxyIp?.coordinates) {
    return (
      greatCircleDistanceKm(local.geolocationCoordinates, proxyIp.coordinates) >
      MAX_SAME_COUNTRY_COORD_DISTANCE_KM
    )
  }
  return false
}

function verdictFromFlags(mainlandChina: boolean, mismatch: boolean): MuyuEnvironmentCheckReason {
  if (mainlandChina && mismatch) {
    return 'mainland-china-and-mismatch'
  }
  if (mainlandChina) {
    return 'mainland-china'
  }
  return mismatch ? 'mismatch' : 'ok'
}

type Item = MuyuEnvironmentCheckItem

function item(
  id: Item['id'],
  status: MuyuEnvironmentCheckStatus,
  mainlandChina: boolean,
  reason: MuyuEnvironmentCheckReason,
  fixKind: MuyuEnvironmentFixKind,
  settingsPane: MuyuEnvironmentSettingsPane | null
): Item {
  return { id, status, mainlandChina, reason, fixKind, settingsPane }
}

function evaluateLocationServicesItem(
  local: MuyuLocalEnvironment,
  proxyIp: MuyuProxyIp | null
): Item {
  if (local.locationServicesState === 'unavailable') {
    return item(
      'location-services',
      'unavailable',
      false,
      'unavailable',
      'manual',
      'location-services'
    )
  }
  if (local.locationServicesState === 'disabled') {
    return item('location-services', 'pass', false, 'location-disabled', null, null)
  }
  const geoCn =
    isMainlandChinaCountry(local.geolocationCountryCode) ||
    (local.geolocationCoordinates
      ? isMainlandChinaCoordinates(local.geolocationCoordinates)
      : false)
  const geoMismatch = geolocationMismatchesIp(local, proxyIp)
  if (geoCn || geoMismatch) {
    return item(
      'location-services',
      'warn',
      geoCn,
      verdictFromFlags(geoCn, geoMismatch),
      local.platform === 'darwin' ? 'manual' : 'auto',
      'location-services'
    )
  }
  return item('location-services', 'pass', false, 'location-enabled', null, null)
}

function evaluateTimezoneItem(
  local: MuyuLocalEnvironment,
  proxyIp: MuyuProxyIp | null,
  clockSkewMs: number | null | undefined
): Item {
  const localCn = isMainlandChinaTimezone(local.timezone, local.rawTimezoneName)
  const ipCn = proxyIp ? isMainlandChinaTimezone(proxyIp.timezone) : false
  const mainlandChina = localCn || ipCn
  const canAutoFix = Boolean(proxyIp?.timezone && isUsableProxyIpRegion(proxyIp))
  if (!local.timezone || !proxyIp?.timezone) {
    return item(
      'timezone',
      mainlandChina ? 'warn' : 'unavailable',
      mainlandChina,
      mainlandChina ? 'mainland-china' : 'unavailable',
      canAutoFix ? 'auto' : 'manual',
      'timezone'
    )
  }
  const matched = timezonesMatch(
    local.timezone,
    local.utcOffsetMinutes,
    proxyIp.timezone,
    proxyIp.utcOffsetMinutes,
    proxyIp.countryCode
  )
  if (mainlandChina || !matched) {
    return item(
      'timezone',
      'warn',
      mainlandChina,
      verdictFromFlags(mainlandChina, !matched),
      canAutoFix ? 'auto' : 'manual',
      'timezone'
    )
  }
  if (typeof clockSkewMs === 'number' && Math.abs(clockSkewMs) > CLOCK_SKEW_WARN_THRESHOLD_MS) {
    return item('timezone', 'warn', false, 'clock-skew', 'manual', 'timezone')
  }
  return item('timezone', 'pass', false, 'ok', null, null)
}

function evaluateLocationMatchItem(local: MuyuLocalEnvironment, proxyIp: MuyuProxyIp | null): Item {
  const regionCode = normalizeCountryCode(local.regionCode)
  const geoCode = normalizeCountryCode(local.geolocationCountryCode)
  const geoCn =
    isMainlandChinaCountry(geoCode) ||
    (local.geolocationCoordinates
      ? isMainlandChinaCoordinates(local.geolocationCoordinates)
      : false)
  const localCn = isMainlandChinaCountry(regionCode) || geoCn
  const ipCn = proxyIp ? isMainlandChinaCountry(proxyIp.countryCode, proxyIp.countryName) : false
  const mainlandChina = localCn || ipCn
  const ipCountry = normalizeCountryCode(proxyIp?.countryCode)
  const regionMismatch = Boolean(regionCode && ipCountry && regionCode !== ipCountry)
  const canFixRegion = Boolean(
    ipCountry &&
    isUsableProxyIpRegion(proxyIp) &&
    (regionMismatch || !regionCode || isMainlandChinaCountry(regionCode))
  )
  const hasLocalLocation = Boolean(regionCode || geoCode || local.geolocationCoordinates)
  if (!hasLocalLocation || !ipCountry) {
    return item(
      'location-match',
      mainlandChina ? 'warn' : 'unavailable',
      mainlandChina,
      mainlandChina ? 'mainland-china' : 'unavailable',
      canFixRegion ? 'auto' : 'manual',
      'region'
    )
  }
  const geoMismatch = geolocationMismatchesIp(local, proxyIp)
  const mismatch = regionMismatch || geoMismatch
  const passed = !mainlandChina && !mismatch
  const geoOnlyIssue = !canFixRegion && (geoCn || geoMismatch)
  return item(
    'location-match',
    passed ? 'pass' : 'warn',
    mainlandChina,
    verdictFromFlags(mainlandChina, mismatch),
    passed
      ? null
      : canFixRegion || (geoOnlyIssue && local.platform !== 'darwin')
        ? 'auto'
        : 'manual',
    passed ? null : geoOnlyIssue ? 'location-services' : 'region'
  )
}

function evaluateSystemLanguageItem(
  local: MuyuLocalEnvironment,
  proxyIp: MuyuProxyIp | null
): Item {
  const localCn =
    isMainlandChinaLocaleTag(local.systemLanguage) || isMainlandChinaLocaleTag(local.systemLocale)
  const ipCn = proxyIp ? isMainlandChinaCountry(proxyIp.countryCode, proxyIp.countryName) : false
  const mainlandChina = localCn || ipCn
  const primaryLanguage = local.systemLanguage ?? local.systemLocale
  const ipCountry = normalizeCountryCode(proxyIp?.countryCode)
  const canAutoFix = Boolean(
    ipCountry && isUsableProxyIpRegion(proxyIp) && local.platform !== 'win32'
  )
  if (!primaryLanguage || !ipCountry) {
    return item(
      'system-language',
      mainlandChina ? 'warn' : 'unavailable',
      mainlandChina,
      mainlandChina ? 'mainland-china' : 'unavailable',
      canAutoFix ? 'auto' : 'manual',
      'language'
    )
  }
  const mismatch = !systemLanguageMatchesIp(primaryLanguage, ipCountry, proxyIp?.languages)
  const passed = !mainlandChina && !mismatch
  return item(
    'system-language',
    passed ? 'pass' : 'warn',
    mainlandChina,
    verdictFromFlags(mainlandChina, mismatch),
    passed ? null : canAutoFix ? 'auto' : 'manual',
    passed ? null : 'language'
  )
}

export type MuyuEnvironmentCheckInput = {
  checkedAt?: number
  route: { kind: MuyuRouteKind; takeover: boolean; proxyUrl?: string; via?: string; ipv6?: boolean }
  proxyIp: MuyuProxyIp | null
  ipStability?: MuyuIpStability | null
  dnsLeak?: MuyuDnsLeak | null
  local: MuyuLocalEnvironment
  aiConnectivity: MuyuAiConnectivity | null
}

export function evaluateMuyuEnvironmentCheck(
  input: MuyuEnvironmentCheckInput
): MuyuEnvironmentCheckReport {
  const { route, proxyIp, local, aiConnectivity } = input
  const ipStability = input.ipStability ?? null
  const dnsLeak = input.dnsLeak ?? aiConnectivity?.dnsLeak ?? null
  const items: Item[] = [
    evaluateProxyIpItem(route, proxyIp),
    evaluateIpStabilityItem(route, proxyIp, ipStability),
    evaluateDnsLeakItem(route, proxyIp, dnsLeak),
    evaluateLocationServicesItem(local, proxyIp),
    evaluateTimezoneItem(local, proxyIp, aiConnectivity?.clockSkewMs),
    evaluateLocationMatchItem(local, proxyIp),
    evaluateSystemLanguageItem(local, proxyIp),
    evaluateAiConnectivityItem(route, proxyIp, aiConnectivity, local)
  ]
  return {
    checkedAt: input.checkedAt ?? Date.now(),
    route,
    proxyIp,
    ...(ipStability ? { ipStability } : {}),
    ...(dnsLeak ? { dnsLeak } : {}),
    local,
    aiConnectivity,
    items,
    hasMainlandChinaWarning: items.some((entry) => entry.mainlandChina),
    hasAnyWarning: items.some((entry) => entry.status === 'warn'),
    allPassed: items.every((entry) => entry.status === 'pass' && !entry.mainlandChina),
    hasAutoFixableItems: items.some((entry) => entry.status !== 'pass' && entry.fixKind === 'auto')
  }
}
