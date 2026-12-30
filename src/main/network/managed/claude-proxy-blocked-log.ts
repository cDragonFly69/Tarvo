import type {
  ClaudeBlockedRequestEntry,
  ClaudeBlockedRequestKind,
  ClaudeEgressAlertDetail,
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../shared/network/managed-network'

export function blockedContextFromConnection(
  active: {
    entry: { host: string; port: string; protocol: string }
    method?: string
    resolvedRoute?: { proxy?: string }
  },
  proxyUrl?: string | null
): ClaudeBlockedRequestContext {
  const port = Number(active.entry.port)
  const normalized = active.entry.protocol.toLowerCase()
  const kind: ClaudeBlockedRequestKind =
    normalized === 'connect' ? 'connect' : normalized === 'websocket' ? 'websocket' : 'http'
  return {
    host: active.entry.host,
    port: Number.isFinite(port) && port > 0 ? port : undefined,
    kind,
    method: active.method,
    proxyUrl: proxyUrl ?? active.resolvedRoute?.proxy ?? null
  }
}
import { countryNameFromCode } from '../../security/network-monitor/network-egress-country'
import type {
  ClaudeEgressCheckPolicy,
  ClaudeEgressGuard,
  ClaudeEgressProbeResult
} from './claude-egress-guard'
import type { ProxyLivenessResult } from './claude-proxy-liveness-probe'

export type ClaudeProxyStallGuardOptions = {
  resolveProxyEndpoint: () => Promise<string | null>
  isProtectionEnabled: () => boolean
  /** Claude requires strict proxy and it is off. */
  isStrictProxyMissing?: () => boolean
  /** Whether any protected connection received bytes this recently, so the proxy still carries data. */
  hasRecentTraffic?: (withinMs: number) => boolean
  onTrip: (state: ClaudeProxyGuardState) => void
  probeProxy?: (proxyUrl: string, timeoutMs: number) => Promise<ProxyLivenessResult>
  egressGuard?: ClaudeEgressGuard
  probeEgress?: (proxyUrl: string, scope: string) => Promise<ClaudeEgressProbeResult | null>
  getEgressPolicy?: () => ClaudeEgressCheckPolicy
  detectSuggestedSystemProxy?: (failedProxyUrl: string | null) => Promise<string | null>
  connectHandshakeTimeoutMs?: number
  firstByteStallTimeoutMs?: number
  activeProbeIntervalMs?: number
  recoveryProbeIntervalMs?: number
  probeTimeoutMs?: number
  stallCooldownMs?: number
  now?: () => number
}

export const DEFAULT_CLAUDE_PROXY_CONNECT_TIMEOUT_MS = 4_000
export const DEFAULT_CLAUDE_FIRST_BYTE_STALL_MS = 6_000
export const DEFAULT_CLAUDE_ACTIVE_PROBE_INTERVAL_MS = 3_000
export const DEFAULT_CLAUDE_RECOVERY_PROBE_INTERVAL_MS = 2_000
export const DEFAULT_CLAUDE_STALL_COOLDOWN_MS = 3_000
export const MAX_RECENT_BLOCKED_REQUESTS = 50
export const CLAUDE_BLOCKED_USER_MESSAGE =
  '代理已断开或无流量，已自动拦住 Claude 请求以保护您的网络与隐私；恢复代理后即可继续。'

export type ClaudeBlockedRequestContext = {
  host: string
  port?: number
  kind: ClaudeBlockedRequestKind
  method?: string
  proxyUrl?: string | null
}

/** Strip embedded username/password credentials from proxy URLs before exposing them to UI/logs. */
export function sanitizeProxyUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') {
    return null
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  if (!trimmed.includes('://')) {
    return trimmed.replace(/^[^/@\s]+@/, '')
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password) {
      parsed.username = ''
      parsed.password = ''
    }
    const formatted = parsed.toString()
    return parsed.pathname === '/' && !parsed.search && !parsed.hash && formatted.endsWith('/')
      ? formatted.slice(0, -1)
      : formatted
  } catch {
    return trimmed.replace(/(^|\/\/)[^/@\s]+@/, '$1')
  }
}

export function plainBlockReasonMessage(
  reason: ClaudeProxyBlockReason,
  detail?: ClaudeEgressAlertDetail | null
): string {
  switch (reason) {
    case 'strict-proxy-off':
      return '严格代理未开启，已暂停 Claude 请求，开启后再继续'
    case 'proxy-missing':
      return '未检测到可用代理'
    case 'proxy-stalled':
      return '代理长时间无数据返回'
    case 'country-jump': {
      const prev = detail?.previousCountry ? countryNameFromCode(detail.previousCountry) : null
      const curr = detail?.currentCountry ? countryNameFromCode(detail.currentCountry) : null
      if (prev && curr) {
        return `出口地区从${prev}跳变为${curr}，已暂停 Claude 请求防触发风控`
      }
      return '出口地区发生跳变，已暂停 Claude 请求防触发风控'
    }
    case 'frequent-ip-change':
      return '出口 IP 频繁变化，已暂停 Claude 请求，等待节点稳定'
    case 'ip-change':
      return '出口 IP 已变更，已暂停 Claude 请求，确认后再继续'
    case 'dns-mismatch':
      return '检测到 DNS 地区与代理出口地区不一致，已暂停 Claude 请求'
    case 'restricted-region': {
      const curr = detail?.currentCountry ? countryNameFromCode(detail.currentCountry) : null
      return curr
        ? `当前出口位于受限地区（${curr}），已暂停 Claude 请求`
        : '当前出口位于受限地区，已暂停 Claude 请求'
    }
    case 'datacenter-ip':
      return '当前出口为机房 IP，已按设置暂停 Claude 连接，请切换住宅节点后继续'
    case 'system-suspending':
      return '电脑休眠中，已暂停 Claude 请求'
    case 'egress-anomaly':
      return '网络出口异常'
    case 'proxy-unreachable':
    default:
      return '代理已断开或未响应'
  }
}

export function createBlockedRequestEntry(input: {
  id: string
  timestamp: number
  reasonCode: ClaudeProxyBlockReason
  context: ClaudeBlockedRequestContext
  fallbackProxyEndpoint: string | null
  egressDetail?: ClaudeEgressAlertDetail | null
}): ClaudeBlockedRequestEntry {
  const { id, timestamp, reasonCode, context, fallbackProxyEndpoint, egressDetail } = input
  return {
    id,
    timestamp,
    host: context.host,
    ...(context.port !== undefined && Number.isFinite(context.port) && context.port > 0
      ? { port: context.port }
      : {}),
    kind: context.kind,
    ...(context.method ? { method: context.method } : {}),
    reasonCode,
    reasonMessage: plainBlockReasonMessage(reasonCode, egressDetail),
    proxyUrl: sanitizeProxyUrl(context.proxyUrl ?? fallbackProxyEndpoint)
  }
}

export function prependBoundedBlockedRequest(
  current: readonly ClaudeBlockedRequestEntry[],
  entry: ClaudeBlockedRequestEntry
): ClaudeBlockedRequestEntry[] {
  return [entry, ...current].slice(0, MAX_RECENT_BLOCKED_REQUESTS)
}

export function createInitialClaudeProxyGuardState(): ClaudeProxyGuardState {
  return {
    blocked: false,
    reason: null,
    proxyEndpoint: null,
    blockedAt: null,
    recoveredAt: null,
    blockedRequestCount: 0,
    blockedCount: 0,
    recentBlockedRequests: [],
    suggestedSystemProxyUrl: null,
    egressDetail: null
  }
}

export function applyBlockedRequestToGuardState(
  state: ClaudeProxyGuardState,
  input: {
    id: string
    timestamp: number
    reasonCode: ClaudeProxyBlockReason
    context: ClaudeBlockedRequestContext
    egressDetail?: ClaudeEgressAlertDetail | null
  }
): ClaudeProxyGuardState {
  const entry = createBlockedRequestEntry({
    ...input,
    fallbackProxyEndpoint: state.proxyEndpoint,
    egressDetail: input.egressDetail ?? state.egressDetail
  })
  return {
    ...state,
    blockedCount: state.blockedCount + 1,
    recentBlockedRequests: prependBoundedBlockedRequest(state.recentBlockedRequests, entry)
  }
}

export function applyClearBlockToGuardState(
  state: ClaudeProxyGuardState,
  now: number,
  recoveredEndpoint?: string
): ClaudeProxyGuardState {
  return {
    ...state,
    blocked: false,
    reason: null,
    proxyEndpoint: sanitizeProxyUrl(recoveredEndpoint) ?? state.proxyEndpoint,
    blockedAt: null,
    recoveredAt: now,
    blockedRequestCount: 0,
    suggestedSystemProxyUrl: null,
    egressDetail: null
  }
}

export class GuardPollTimers {
  private activeTimer: ReturnType<typeof setInterval> | null = null
  private recoveryTimer: ReturnType<typeof setInterval> | null = null
  private activeIntervalMs: number | null = null
  private recoveryIntervalMs: number | null = null

  start(kind: 'active' | 'recovery', intervalMs: number, fn: () => void): void {
    if (kind === 'active') {
      if (this.activeTimer && this.activeIntervalMs === intervalMs) {
        return
      }
      this.stop('active')
      this.activeIntervalMs = intervalMs
      this.activeTimer = setInterval(fn, intervalMs)
      this.activeTimer.unref?.()
    } else if (kind === 'recovery') {
      if (this.recoveryTimer && this.recoveryIntervalMs === intervalMs) {
        return
      }
      this.stop('recovery')
      this.recoveryIntervalMs = intervalMs
      this.recoveryTimer = setInterval(fn, intervalMs)
      this.recoveryTimer.unref?.()
    }
  }

  stop(kind: 'active' | 'recovery'): void {
    if (kind === 'active' && this.activeTimer) {
      clearInterval(this.activeTimer)
      this.activeTimer = null
      this.activeIntervalMs = null
    } else if (kind === 'recovery' && this.recoveryTimer) {
      clearInterval(this.recoveryTimer)
      this.recoveryTimer = null
      this.recoveryIntervalMs = null
    }
  }

  stopAll(): void {
    this.stop('active')
    this.stop('recovery')
  }
}

export function applyTripToGuardState(
  state: ClaudeProxyGuardState,
  input: {
    reason: ClaudeProxyBlockReason
    proxyEndpoint: string | null
    now: number
    wasBlocked: boolean
    egressDetail?: ClaudeEgressAlertDetail | null
  }
): { state: ClaudeProxyGuardState; sanitizedEndpoint: string | null } {
  const sanitizedEndpoint = sanitizeProxyUrl(input.proxyEndpoint)
  return {
    sanitizedEndpoint,
    state: {
      ...state,
      blocked: true,
      reason: input.reason,
      proxyEndpoint: sanitizedEndpoint ?? state.proxyEndpoint,
      blockedAt: input.wasBlocked ? state.blockedAt : input.now,
      blockedRequestCount: state.blockedRequestCount + (input.wasBlocked ? 0 : 1),
      ...(input.egressDetail !== undefined ? { egressDetail: input.egressDetail } : {})
    }
  }
}

export function applyClearBlockedLogToGuardState(
  state: ClaudeProxyGuardState
): ClaudeProxyGuardState {
  return {
    ...state,
    blockedRequestCount: 0,
    blockedCount: 0,
    recentBlockedRequests: []
  }
}
