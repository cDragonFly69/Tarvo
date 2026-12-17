/**
 * 复刻自 Muyu `out/shared/muyu/environment-check/evaluate-ai-connectivity.js`。
 * 无凭证（匿名）AI 接口探测结果的归类与评估：401/要 API key 的 403 只能证明"可达"。
 */
import {
  isClaudeRestrictedCountry,
  isClaudeRestrictedTimezone,
  normalizeExtendedCountryCode
} from './ai-restricted-regions'
import type {
  MuyuAiConnectivity,
  MuyuAiEndpointStatus,
  MuyuDnsLeak,
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentRoute,
  MuyuLocalEnvironment,
  MuyuProxyIp
} from './environment-check-types'
import {
  isMainlandChinaCoordinates,
  isMainlandChinaCountry,
  isMainlandChinaTimezone,
  normalizeCountryCode
} from './mainland-china-signals'

const REGION_BLOCKED_BODY_PATTERN =
  /unsupported_country_region_territory|country,\s*region,\s*or\s*territory\s*not\s*supported|user\s+location\s+is\s+not\s+supported|USER_LOCATION_INVALID|not\s+available\s+in\s+your\s+(?:country|region|location)|blocked\s+in\s+your\s+(?:country|region)/i

const AUTH_REQUIRED_403_BODY_PATTERN =
  /unregistered\s+callers|api\s*key|authentication_error|missing\s+bearer|no\s+credentials|unauthenticated|invalid\s+api\s+key|authorization/i

export function classifyMuyuAiEndpointResponse(
  httpStatus: number,
  bodySnippet: string
): MuyuAiEndpointStatus {
  if (httpStatus === 451 || REGION_BLOCKED_BODY_PATTERN.test(bodySnippet)) {
    return 'region-blocked'
  }
  if (httpStatus === 403) {
    return AUTH_REQUIRED_403_BODY_PATTERN.test(bodySnippet) ? 'reachable' : 'region-blocked'
  }
  if (httpStatus >= 200 && httpStatus < 500) {
    return 'reachable'
  }
  return 'unreachable'
}

type AiDnsLeakVerdict = 'none' | 'mainland-china' | 'restricted-or-mismatch'

function assessAiDnsLeak(
  proxyIp: MuyuProxyIp | null,
  aiConnectivity: MuyuAiConnectivity
): AiDnsLeakVerdict {
  const dnsLeak: MuyuDnsLeak | null = aiConnectivity.dnsLeak ?? null
  const signals = [
    ...(dnsLeak?.resolvers ?? []).map((resolver) => ({
      code: resolver.countryCode,
      name: resolver.countryName
    })),
    ...(dnsLeak?.dohCountryCode ? [{ code: dnsLeak.dohCountryCode, name: null }] : [])
  ]
  if (signals.length === 0) {
    return 'none'
  }
  const ipCountry = normalizeCountryCode(proxyIp?.countryCode)
  for (const signal of signals) {
    if (isMainlandChinaCountry(signal.code, signal.name)) {
      return 'mainland-china'
    }
  }
  for (const signal of signals) {
    if (isClaudeRestrictedCountry(signal.code, signal.name)) {
      return 'restricted-or-mismatch'
    }
    const normalized = normalizeExtendedCountryCode(signal.code)
    if (ipCountry && normalized && normalized !== ipCountry) {
      return 'restricted-or-mismatch'
    }
  }
  return 'none'
}

export function evaluateAiConnectivityItem(
  route: MuyuEnvironmentRoute,
  proxyIp: MuyuProxyIp | null,
  aiConnectivity: MuyuAiConnectivity | null,
  local: MuyuLocalEnvironment
): MuyuEnvironmentCheckItem {
  const ipCn = proxyIp
    ? isMainlandChinaCountry(proxyIp.countryCode, proxyIp.countryName) ||
      isMainlandChinaTimezone(proxyIp.timezone) ||
      (proxyIp.coordinates ? isMainlandChinaCoordinates(proxyIp.coordinates) : false)
    : false
  if (ipCn) {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: true,
      reason: 'mainland-china',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (route.kind === 'none' && route.takeover) {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: false,
      reason: 'no-proxy',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (
    proxyIp &&
    (isClaudeRestrictedCountry(proxyIp.countryCode, proxyIp.countryName) ||
      isClaudeRestrictedTimezone(proxyIp.timezone))
  ) {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: false,
      reason: 'ai-region-blocked',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (!aiConnectivity || aiConnectivity.endpoints.length === 0) {
    return {
      id: 'ai-connectivity',
      status: 'unavailable',
      mainlandChina: false,
      reason: 'unavailable',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  const dnsLeakVerdict = assessAiDnsLeak(proxyIp, aiConnectivity)
  if (dnsLeakVerdict === 'mainland-china') {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: true,
      reason: 'ai-dns-leak',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (aiConnectivity.endpoints.some((endpoint) => endpoint.status === 'region-blocked')) {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: false,
      reason: 'ai-region-blocked',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (aiConnectivity.endpoints.some((endpoint) => endpoint.status !== 'reachable')) {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: false,
      reason: 'ai-unreachable',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  if (dnsLeakVerdict === 'restricted-or-mismatch') {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: false,
      reason: 'ai-dns-leak',
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  const conflict = local?.externalClaudeDesktopRunning
    ? 'external-claude-desktop'
    : local?.wslProxyBridgeUnavailable
      ? 'wsl-proxy-bridge'
      : local?.shellDotfileConflicts?.length
        ? 'shell-dotfile-conflict'
        : null
  if (conflict) {
    return {
      id: 'ai-connectivity',
      status: 'warn',
      mainlandChina: false,
      reason: conflict,
      fixKind: 'manual',
      settingsPane: 'network'
    }
  }
  return {
    id: 'ai-connectivity',
    status: 'pass',
    mainlandChina: false,
    reason: 'ok',
    fixKind: null,
    settingsPane: null
  }
}
