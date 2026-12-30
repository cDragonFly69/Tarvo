import type {
  ClaudeBlockedRequestEntry,
  ClaudeBlockedRequestKind,
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../../shared/network/managed-network'
import type { Translate } from '@/i18n/use-translate'

export const EMPTY_BLOCKED_REQUESTS: readonly ClaudeBlockedRequestEntry[] = Object.freeze([])

const COUNTRY_DISPLAY_ZH: Record<string, string> = {
  US: '美国',
  JP: '日本',
  SG: '新加坡',
  HK: '中国香港',
  TW: '中国台湾',
  KR: '韩国',
  GB: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  CN: '中国',
  MO: '中国澳门',
  IR: '伊朗',
  KP: '朝鲜'
}

function displayCountryLabel(code: string | null | undefined): string | null {
  const upper = code?.trim().toUpperCase()
  if (!upper) {
    return null
  }
  return COUNTRY_DISPLAY_ZH[upper] ?? upper
}

export function formatDisplayProxyHost(proxyUrl: string | null | undefined): string | null {
  const trimmed = proxyUrl?.trim()
  if (!trimmed) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.host || trimmed
  } catch {
    return trimmed
  }
}

export function canTrustEgressState(state: ClaudeProxyGuardState | null | undefined): boolean {
  if (!state?.blocked) {
    return false
  }
  return (
    state.reason === 'frequent-ip-change' ||
    state.reason === 'country-jump' ||
    state.reason === 'ip-change' ||
    state.reason === 'egress-anomaly'
  )
}

export function getSuggestedSystemProxyNotice(
  t: Translate,
  state: ClaudeProxyGuardState | null | undefined
): string | null {
  const suggested = formatDisplayProxyHost(state?.suggestedSystemProxyUrl)
  if (!suggested) {
    return null
  }
  const current = formatDisplayProxyHost(state?.proxyEndpoint)
  if (current) {
    return t(
      'components.rightSidebar.network.claudeProxySuggestedSwitchNotice',
      'Configured proxy {{current}} is closed, while system proxy {{suggested}} is running and reachable.',
      { current, suggested }
    )
  }
  return t(
    'components.rightSidebar.network.claudeProxySuggestedOnlyNotice',
    'Current proxy is unavailable, while system proxy {{suggested}} is running and reachable.',
    { suggested }
  )
}

export function getPlainBlockBannerText(
  t: Translate,
  reason: ClaudeProxyBlockReason | null | undefined,
  state?: ClaudeProxyGuardState | null
): string {
  if (
    (reason === 'proxy-unreachable' || reason === 'proxy-stalled' || reason === 'proxy-missing') &&
    state?.suggestedSystemProxyUrl
  ) {
    const suggestedNotice = getSuggestedSystemProxyNotice(t, state)
    if (suggestedNotice) {
      return suggestedNotice
    }
  }
  const detail = state?.egressDetail
  if (
    detail?.requiredStableMs != null &&
    (reason === 'country-jump' || reason === 'frequent-ip-change')
  ) {
    const elapsed = detail.stableElapsedMs ?? 0
    const progress =
      detail.currentIpStableSince == null
        ? t(
            'components.rightSidebar.network.claudeWaitingVerification',
            'Claude paused pending exit and DNS verification.'
          )
        : t(
            'components.rightSidebar.network.claudeWaitingStability',
            'Waiting for a stable exit. Stable for {{minutes}} min. Claude resumes after {{total}} stable minutes ({{remaining}} min left).',
            {
              minutes: Math.floor(elapsed / 60_000),
              total: Math.ceil(detail.requiredStableMs / 60_000),
              remaining: Math.max(0, Math.ceil((detail.requiredStableMs - elapsed) / 60_000))
            }
          )
    return [getPlainBlockReasonLabel(t, reason), progress].join(' · ')
  }
  if (reason === 'country-jump') {
    const prev = displayCountryLabel(state?.egressDetail?.previousCountry)
    const curr = displayCountryLabel(state?.egressDetail?.currentCountry)
    if (prev && curr) {
      return t(
        'components.rightSidebar.network.claudeProxyCountryJumpNotice',
        'Exit region changed from {{prev}} to {{curr}}. Claude requests are paused to avoid risk checks.',
        { prev, curr }
      )
    }
    return t(
      'components.rightSidebar.network.claudeProxyCountryJumpFallbackNotice',
      'Exit region changed. Claude requests are paused to avoid risk checks; trust the new exit to continue.'
    )
  }
  if (reason === 'ip-change') {
    const prevIp = state?.egressDetail?.previousIp
    const currIp = state?.egressDetail?.currentIp
    if (prevIp && currIp) {
      return t(
        'components.rightSidebar.network.claudeProxyIpChangeNotice',
        'Exit IP changed from {{prev}} to {{curr}}. Claude requests are paused until you confirm.',
        { prev: prevIp, curr: currIp }
      )
    }
    return t(
      'components.rightSidebar.network.claudeProxyIpChangeFallbackNotice',
      'Current exit IP changed. Claude requests are paused until you trust the new exit.'
    )
  }
  if (reason === 'dns-mismatch') {
    return t(
      'components.rightSidebar.network.claudeProxyDnsMismatchNotice',
      'DNS region does not match the proxy exit region. Claude requests are paused to prevent location leaks.'
    )
  }
  if (reason === 'restricted-region') {
    const curr = displayCountryLabel(state?.egressDetail?.currentCountry)
    if (curr) {
      return t(
        'components.rightSidebar.network.claudeProxyRestrictedRegionNotice',
        'Current exit is in a restricted region ({{region}}). Claude requests are paused; switch to a supported region and retry.',
        { region: curr }
      )
    }
    return t(
      'components.rightSidebar.network.claudeProxyRestrictedRegionFallbackNotice',
      'Current exit is in a restricted region. Claude requests are paused; switch to a supported region and retry.'
    )
  }
  if (reason === 'datacenter-ip') {
    return t(
      'components.rightSidebar.network.claudeProxyDatacenterIpNotice',
      'Claude connections paused because the current IP belongs to a data center. Switch to a residential connection to continue.'
    )
  }
  if (reason === 'system-suspending') {
    return t(
      'components.rightSidebar.network.claudeProxySuspendingNotice',
      'Computer is going to sleep. Claude requests are paused and will resume after wake once the proxy responds.'
    )
  }
  if (reason === 'strict-proxy-off') {
    return t(
      'components.rightSidebar.network.claudeStrictProxyOffNotice',
      'Strict proxy is off, so no Claude request is sent. Turn it on and Claude resumes once the proxy responds.'
    )
  }
  if (reason === 'proxy-missing') {
    return t(
      'components.rightSidebar.network.claudeProxyMissingNotice',
      'No available proxy detected. Claude requests are paused locally to protect your network and privacy; enable your proxy to continue.'
    )
  }
  return t(
    'components.rightSidebar.network.claudeProxyBlockedNotice',
    'Proxy disconnected or idle. Claude requests are paused locally to protect your network and privacy; resume once the proxy is back.'
  )
}

export function getPlainBlockReasonLabel(
  t: Translate,
  reason: ClaudeProxyBlockReason | null | undefined
): string {
  switch (reason) {
    case 'strict-proxy-off':
      return t('components.rightSidebar.network.claudeBlockReasonStrictOff', 'Strict proxy is off')
    case 'proxy-missing':
      return t(
        'components.rightSidebar.network.claudeBlockReasonMissing',
        'No available proxy detected'
      )
    case 'proxy-stalled':
      return t(
        'components.rightSidebar.network.claudeBlockReasonStalled',
        'Proxy returned no data for too long'
      )
    case 'frequent-ip-change':
      return t('components.rightSidebar.network.claudeFrequentIp', 'Exit IP changed frequently')
    case 'country-jump':
      return t(
        'components.rightSidebar.network.claudeBlockReasonCountryJump',
        'Exit region changed'
      )
    case 'ip-change':
      return t('components.rightSidebar.network.claudeBlockReasonIpChange', 'Exit IP changed')
    case 'dns-mismatch':
      return t(
        'components.rightSidebar.network.claudeBlockReasonDnsMismatch',
        'DNS region differs from proxy exit'
      )
    case 'datacenter-ip':
      return t(
        'components.rightSidebar.network.claudeBlockReasonDatacenter',
        'Data center IP detected'
      )
    case 'restricted-region':
      return t(
        'components.rightSidebar.network.claudeBlockReasonRestrictedRegion',
        'Exit is in a restricted region'
      )
    case 'system-suspending':
      return t(
        'components.rightSidebar.network.claudeBlockReasonSuspending',
        'Paused while computer sleeps'
      )
    case 'egress-anomaly':
      return t(
        'components.rightSidebar.network.claudeBlockReasonEgress',
        'Network exit anomaly detected'
      )
    case 'proxy-unreachable':
    default:
      return t(
        'components.rightSidebar.network.claudeBlockReasonUnreachable',
        'Proxy disconnected or unresponsive'
      )
  }
}

export function getPlainRequestKindLabel(t: Translate, kind: ClaudeBlockedRequestKind): string {
  switch (kind) {
    case 'http':
      return t('components.rightSidebar.network.claudeBlockKindHttp', 'Standard request')
    case 'connect':
      return t('components.rightSidebar.network.claudeBlockKindConnect', 'Encrypted connection')
    case 'websocket':
      return t('components.rightSidebar.network.claudeBlockKindWebsocket', 'Live connection')
    case 'tunnel_cut':
      return t('components.rightSidebar.network.claudeBlockKindTunnelCut', 'Active connection cut')
  }
}

export function getPlainActionBadgeLabel(t: Translate, kind: ClaudeBlockedRequestKind): string {
  if (kind === 'tunnel_cut') {
    return t('components.rightSidebar.network.claudeBlockActionCut', 'Connection cut')
  }
  return t('components.rightSidebar.network.claudeBlockActionBlocked', 'Blocked')
}

export function formatBlockedTimestamp(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return '--:--:--'
  }
  const date = new Date(timestamp)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function formatBlockedTarget(host: string, port?: number): string {
  return port && Number.isFinite(port) && port > 0 ? `${host}:${port}` : host
}

export function resolveBlockedDisplayCount(
  state: ClaudeProxyGuardState | null | undefined
): number {
  if (!state) {
    return 0
  }
  if (typeof state.blockedCount === 'number' && state.blockedCount > 0) {
    return state.blockedCount
  }
  return state.recentBlockedRequests?.length ?? 0
}
