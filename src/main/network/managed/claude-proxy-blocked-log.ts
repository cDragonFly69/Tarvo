import type {
  ClaudeBlockedRequestEntry,
  ClaudeBlockedRequestKind,
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../shared/network/managed-network'

import type { ProxyLivenessResult } from './claude-proxy-liveness-probe'

export type ClaudeProxyStallGuardOptions = {
  resolveProxyEndpoint: () => Promise<string | null>
  isProtectionEnabled: () => boolean
  onTrip: (state: ClaudeProxyGuardState) => void
  probeProxy?: (proxyUrl: string, timeoutMs: number) => Promise<ProxyLivenessResult>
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

export function plainBlockReasonMessage(reason: ClaudeProxyBlockReason): string {
  switch (reason) {
    case 'proxy-missing':
      return '未检测到可用代理'
    case 'proxy-stalled':
      return '代理长时间无数据返回'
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
}): ClaudeBlockedRequestEntry {
  const { id, timestamp, reasonCode, context, fallbackProxyEndpoint } = input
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
    reasonMessage: plainBlockReasonMessage(reasonCode),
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
    recentBlockedRequests: []
  }
}

export function applyBlockedRequestToGuardState(
  state: ClaudeProxyGuardState,
  input: {
    id: string
    timestamp: number
    reasonCode: ClaudeProxyBlockReason
    context: ClaudeBlockedRequestContext
  }
): ClaudeProxyGuardState {
  const entry = createBlockedRequestEntry({
    ...input,
    fallbackProxyEndpoint: state.proxyEndpoint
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
    blockedRequestCount: 0
  }
}

export class GuardPollTimers {
  private activeTimer: ReturnType<typeof setInterval> | null = null
  private recoveryTimer: ReturnType<typeof setInterval> | null = null

  start(kind: 'active' | 'recovery', intervalMs: number, fn: () => void): void {
    if (kind === 'active' && !this.activeTimer) {
      this.activeTimer = setInterval(fn, intervalMs)
      this.activeTimer.unref?.()
    } else if (kind === 'recovery' && !this.recoveryTimer) {
      this.recoveryTimer = setInterval(fn, intervalMs)
      this.recoveryTimer.unref?.()
    }
  }

  stop(kind: 'active' | 'recovery'): void {
    if (kind === 'active' && this.activeTimer) {
      clearInterval(this.activeTimer)
      this.activeTimer = null
    } else if (kind === 'recovery' && this.recoveryTimer) {
      clearInterval(this.recoveryTimer)
      this.recoveryTimer = null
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
      blockedRequestCount: state.blockedRequestCount + (input.wasBlocked ? 0 : 1)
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
