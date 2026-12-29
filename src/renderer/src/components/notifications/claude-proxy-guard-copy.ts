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
      '当前配置的 {{current}} 已关闭，检测到系统代理 {{suggested}} 正常可用。',
      { current, suggested }
    )
  }
  return t(
    'components.rightSidebar.network.claudeProxySuggestedOnlyNotice',
    '当前代理不可用，检测到系统代理 {{suggested}} 正常可用，可一键切换。',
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
            'Waiting for exit and DNS verification.'
          )
        : t(
            'components.rightSidebar.network.claudeWaitingStability',
            'Stable for {{minutes}} min. Claude resumes after {{total}} stable minutes ({{remaining}} min left).',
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
        '出口地区从{{prev}}跳变为{{curr}}，已暂停 Claude 请求防触发风控。',
        { prev, curr }
      )
    }
    return t(
      'components.rightSidebar.network.claudeProxyCountryJumpFallbackNotice',
      '出口地区发生变化，已暂停 Claude 请求防触发风控；确认信任新出口后即可继续。'
    )
  }
  if (reason === 'ip-change') {
    const prevIp = state?.egressDetail?.previousIp
    const currIp = state?.egressDetail?.currentIp
    if (prevIp && currIp) {
      return t(
        'components.rightSidebar.network.claudeProxyIpChangeNotice',
        '出口 IP 已从 {{prev}} 变更为 {{curr}}，已暂停 Claude 请求，确认后即可继续。',
        { prev: prevIp, curr: currIp }
      )
    }
    return t(
      'components.rightSidebar.network.claudeProxyIpChangeFallbackNotice',
      '当前出口 IP 已变更，已暂停 Claude 请求，确认信任新出口后即可继续。'
    )
  }
  if (reason === 'dns-mismatch') {
    return t(
      'components.rightSidebar.network.claudeProxyDnsMismatchNotice',
      '检测到 DNS 地区与代理出口地区不一致，已暂停 Claude 请求以防位置泄露。'
    )
  }
  if (reason === 'restricted-region') {
    const curr = displayCountryLabel(state?.egressDetail?.currentCountry)
    if (curr) {
      return t(
        'components.rightSidebar.network.claudeProxyRestrictedRegionNotice',
        '当前出口位于受限地区（{{region}}），已暂停 Claude 请求以保护账号安全，请切换节点后重试。',
        { region: curr }
      )
    }
    return t(
      'components.rightSidebar.network.claudeProxyRestrictedRegionFallbackNotice',
      '当前出口位于受限地区，已暂停 Claude 请求以保护账号安全，请切换节点后重试。'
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
      '电脑休眠中，已暂停 Claude 请求；唤醒并确认代理正常后会自动恢复。'
    )
  }
  if (reason === 'proxy-missing') {
    return t(
      'components.rightSidebar.network.claudeProxyMissingNotice',
      '当前未检测到可用代理，已自动拦住 Claude 请求以保护您的网络与隐私；开启代理后即可继续。'
    )
  }
  return t(
    'components.rightSidebar.network.claudeProxyBlockedNotice',
    '代理已断开或无流量，已自动拦住 Claude 请求以保护您的网络与隐私；恢复代理后即可继续。'
  )
}

export function getPlainBlockReasonLabel(
  t: Translate,
  reason: ClaudeProxyBlockReason | null | undefined
): string {
  switch (reason) {
    case 'proxy-missing':
      return t('components.rightSidebar.network.claudeBlockReasonMissing', '未检测到可用代理')
    case 'proxy-stalled':
      return t('components.rightSidebar.network.claudeBlockReasonStalled', '代理长时间无数据返回')
    case 'frequent-ip-change':
      return t('components.rightSidebar.network.claudeFrequentIp', 'Exit IP changed frequently')
    case 'country-jump':
      return t('components.rightSidebar.network.claudeBlockReasonCountryJump', '出口地区发生跳变')
    case 'ip-change':
      return t('components.rightSidebar.network.claudeBlockReasonIpChange', '出口 IP 已变更')
    case 'dns-mismatch':
      return t(
        'components.rightSidebar.network.claudeBlockReasonDnsMismatch',
        'DNS 地区与代理出口不一致'
      )
    case 'datacenter-ip':
      return t(
        'components.rightSidebar.network.claudeBlockReasonDatacenter',
        'Data center IP detected'
      )
    case 'restricted-region':
      return t(
        'components.rightSidebar.network.claudeBlockReasonRestrictedRegion',
        '当前出口位于受限地区'
      )
    case 'system-suspending':
      return t('components.rightSidebar.network.claudeBlockReasonSuspending', '电脑休眠保护中')
    case 'egress-anomaly':
      return t('components.rightSidebar.network.claudeBlockReasonEgress', '网络出口异常')
    case 'proxy-unreachable':
    default:
      return t('components.rightSidebar.network.claudeBlockReasonUnreachable', '代理已断开或未响应')
  }
}

export function getPlainRequestKindLabel(t: Translate, kind: ClaudeBlockedRequestKind): string {
  switch (kind) {
    case 'http':
      return t('components.rightSidebar.network.claudeBlockKindHttp', '普通请求')
    case 'connect':
      return t('components.rightSidebar.network.claudeBlockKindConnect', '加密连接')
    case 'websocket':
      return t('components.rightSidebar.network.claudeBlockKindWebsocket', '实时长连接')
    case 'tunnel_cut':
      return t('components.rightSidebar.network.claudeBlockKindTunnelCut', '已切断活跃连接')
  }
}

export function getPlainActionBadgeLabel(t: Translate, kind: ClaudeBlockedRequestKind): string {
  if (kind === 'tunnel_cut') {
    return t('components.rightSidebar.network.claudeBlockActionCut', '已切断连接')
  }
  return t('components.rightSidebar.network.claudeBlockActionBlocked', '已拦截')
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
