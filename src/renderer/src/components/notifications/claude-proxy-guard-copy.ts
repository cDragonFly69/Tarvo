import type {
  ClaudeBlockedRequestEntry,
  ClaudeBlockedRequestKind,
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../../shared/network/managed-network'
import type { Translate } from '@/i18n/use-translate'

export const EMPTY_BLOCKED_REQUESTS: readonly ClaudeBlockedRequestEntry[] = Object.freeze([])

export function getPlainBlockBannerText(
  t: Translate,
  reason: ClaudeProxyBlockReason | null | undefined
): string {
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
