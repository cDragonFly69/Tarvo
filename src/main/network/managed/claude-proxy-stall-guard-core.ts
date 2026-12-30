import type {
  ClaudeEgressAlertDetail,
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import {
  isProxyConnectivityBlockReason,
  probeSuggestedSystemProxyUpdate
} from './claude-proxy-guard-helpers'
import {
  CLAUDE_BLOCKED_USER_MESSAGE,
  plainBlockReasonMessage,
  applyBlockedRequestToGuardState,
  applyClearBlockedLogToGuardState,
  applyClearBlockToGuardState,
  createInitialClaudeProxyGuardState,
  DEFAULT_CLAUDE_ACTIVE_PROBE_INTERVAL_MS,
  DEFAULT_CLAUDE_FIRST_BYTE_STALL_MS,
  DEFAULT_CLAUDE_PROXY_CONNECT_TIMEOUT_MS,
  DEFAULT_CLAUDE_RECOVERY_PROBE_INTERVAL_MS,
  DEFAULT_CLAUDE_STALL_COOLDOWN_MS,
  GuardPollTimers,
  type ClaudeBlockedRequestContext,
  type ClaudeProxyStallGuardOptions
} from './claude-proxy-blocked-log'
import { isClaudeOriginHost } from './claude-origin-host'
import {
  classifyProxyDialError,
  isProxyDialFault,
  DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS,
  probeProxyProtocolResponsive,
  type ProxyLivenessResult
} from './claude-proxy-liveness-probe'

import { ClaudeEgressGuard } from './claude-egress-guard'

export type ResolvedGuardConfig = {
  activeMs: number
  recoveryMs: number
  probeMs: number
  cooldownMs: number
  now: () => number
  probeProxy: (proxyUrl: string, timeoutMs: number) => Promise<ProxyLivenessResult>
  egressGuard?: ClaudeEgressGuard
}

/** Shared state and listener base for ClaudeProxyStallGuard. */
export abstract class ClaudeProxyGuardStateBase {
  readonly connectHandshakeTimeoutMs: number
  readonly firstByteStallTimeoutMs: number
  protected readonly cfg: ResolvedGuardConfig
  protected state: ClaudeProxyGuardState = createInitialClaudeProxyGuardState()
  protected blockedEntrySeq = 0
  protected activeClaudeConnections = 0
  protected readonly timers = new GuardPollTimers()
  protected probeInFlight = false
  protected livenessProbePromise: Promise<void> | null = null
  protected recoveryInFlight: Promise<ClaudeProxyGuardState> | null = null
  protected suggestedProxyProbeInFlight = false
  protected systemSuspending = false
  protected suspendEpoch = 0
  protected proxyRevision = 0
  protected cooldownUntil = 0
  protected disposed = false
  protected readonly listeners = new Set<(state: ClaudeProxyGuardState) => void>()

  constructor(protected readonly options: ClaudeProxyStallGuardOptions) {
    const now = options.now ?? (() => Date.now())
    this.connectHandshakeTimeoutMs =
      options.connectHandshakeTimeoutMs ?? DEFAULT_CLAUDE_PROXY_CONNECT_TIMEOUT_MS
    this.firstByteStallTimeoutMs =
      options.firstByteStallTimeoutMs ?? DEFAULT_CLAUDE_FIRST_BYTE_STALL_MS
    this.cfg = {
      activeMs: options.activeProbeIntervalMs ?? DEFAULT_CLAUDE_ACTIVE_PROBE_INTERVAL_MS,
      recoveryMs: options.recoveryProbeIntervalMs ?? DEFAULT_CLAUDE_RECOVERY_PROBE_INTERVAL_MS,
      probeMs: options.probeTimeoutMs ?? DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS,
      cooldownMs: options.stallCooldownMs ?? DEFAULT_CLAUDE_STALL_COOLDOWN_MS,
      now,
      probeProxy: options.probeProxy ?? probeProxyProtocolResponsive,
      egressGuard:
        options.egressGuard ??
        (options.probeEgress
          ? new ClaudeEgressGuard({ probeEgress: options.probeEgress, now })
          : undefined)
    }
  }

  abstract trip(
    reason: ClaudeProxyBlockReason,
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext
  ): void

  assertAllowed(context?: ClaudeBlockedRequestContext): void {
    this.enforceStrictProxy()
    if (!this.state.blocked && !this.systemSuspending) {
      return
    }
    const reason = this.systemSuspending
      ? 'system-suspending'
      : (this.state.reason ?? 'proxy-unreachable')
    this.state = { ...this.state, blockedRequestCount: this.state.blockedRequestCount + 1 }
    if (context) {
      this.appendBlockedEntry(reason, context)
    }
    this.emit()
    const msg = isProxyConnectivityBlockReason(reason)
      ? CLAUDE_BLOCKED_USER_MESSAGE
      : plainBlockReasonMessage(reason, this.state.egressDetail)
    throw new TavroShieldBlockedError('SHIELD_PROXY_UNREACHABLE', msg)
  }

  /** Settles the strict-proxy block from live settings, so no other recovery path can lift it. */
  enforceStrictProxy(): boolean {
    if (!this.options.isStrictProxyMissing?.()) {
      return false
    }
    if (this.state.reason !== 'strict-proxy-off') {
      this.trip('strict-proxy-off', null)
    }
    return true
  }

  reportConnectionError(
    error: unknown,
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext
  ): boolean {
    const reason = classifyProxyDialError(error)
    if (!reason || (!isProxyDialFault(error) && this.isIsolatedFailure(reason, context))) {
      return false
    }
    this.trip(reason, proxyEndpoint, context)
    return true
  }

  /** False when only this connection stalled, which ends without pausing the others. */
  reportFirstByteStall(
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext
  ): boolean {
    if (this.isIsolatedFailure('proxy-stalled', context)) {
      return false
    }
    this.trip('proxy-stalled', proxyEndpoint, context)
    return true
  }

  /** A dead site an agent's command opened, or one slow connection while others receive data, says
   *  nothing about the proxy. */
  private isIsolatedFailure(
    reason: ClaudeProxyBlockReason,
    context?: ClaudeBlockedRequestContext
  ): boolean {
    return (
      (context !== undefined && !isClaudeOriginHost(context.host)) ||
      (reason === 'proxy-stalled' &&
        this.options.hasRecentTraffic?.(this.firstByteStallTimeoutMs) === true)
    )
  }

  snapshot(): ClaudeProxyGuardState {
    return {
      ...this.state,
      recentBlockedRequests: this.state.recentBlockedRequests.slice(),
      egressDetail: this.state.egressDetail ? { ...this.state.egressDetail } : null
    }
  }

  getHealthSignals() {
    return this.cfg.egressGuard?.getHealthSignals()
  }

  isBlocked(): boolean {
    return this.state.blocked || this.systemSuspending
  }

  get isSystemSuspending(): boolean {
    return this.systemSuspending
  }

  subscribe(listener: (state: ClaudeProxyGuardState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  protected emit(): void {
    const snap = this.snapshot()
    for (const listener of this.listeners) {
      try {
        listener(snap)
      } catch {
        // Never allow a listener error to break network guard transitions.
      }
    }
  }

  protected appendBlockedEntry(
    reasonCode: ClaudeProxyBlockReason,
    context: ClaudeBlockedRequestContext
  ): void {
    const timestamp = this.cfg.now()
    this.state = applyBlockedRequestToGuardState(this.state, {
      id: `blk-${timestamp}-${++this.blockedEntrySeq}`,
      timestamp,
      reasonCode,
      context
    })
  }

  protected runProbe(endpoint: string): Promise<ProxyLivenessResult> {
    return this.cfg
      .probeProxy(endpoint, this.cfg.probeMs)
      .catch((): ProxyLivenessResult => ({ responsive: false, error: 'PROBE_FAILED' }))
  }

  async probeCurrentProxyResponsive(proxyEndpoint?: string | null): Promise<boolean> {
    const endpoint = proxyEndpoint ?? (await this.options.resolveProxyEndpoint().catch(() => null))
    return endpoint ? (await this.runProbe(endpoint)).responsive : false
  }

  recordTunnelCut(input: {
    host: string
    port?: number
    method?: string
    proxyUrl?: string | null
    reasonCode?: ClaudeProxyBlockReason
  }): void {
    if (this.disposed) {
      return
    }
    this.appendBlockedEntry(input.reasonCode ?? this.state.reason ?? 'proxy-stalled', {
      ...input,
      kind: 'tunnel_cut',
      proxyUrl: input.proxyUrl ?? this.state.proxyEndpoint
    })
    this.emit()
  }

  clearBlockedLog(): ClaudeProxyGuardState {
    this.state = applyClearBlockedLogToGuardState(this.state)
    this.emit()
    return this.snapshot()
  }

  protected clearBlockState(recoveredEndpoint?: string, onRestartActive?: () => void): void {
    if (this.enforceStrictProxy()) {
      return
    }
    this.timers.stop('recovery')
    if (!this.state.blocked) {
      return
    }
    this.cooldownUntil = 0
    this.state = applyClearBlockToGuardState(this.state, this.cfg.now(), recoveredEndpoint)
    if (this.activeClaudeConnections > 0 && this.options.isProtectionEnabled()) {
      onRestartActive?.()
    }
    this.emit()
  }

  protected setEgressBlockedDetail(
    reason: ClaudeProxyBlockReason,
    egressDetail: ClaudeEgressAlertDetail
  ): void {
    this.state = { ...this.state, reason, egressDetail }
    this.emit()
  }

  protected async refreshSuggestedSystemProxy(failedEndpoint: string | null): Promise<void> {
    if (
      this.disposed ||
      this.suggestedProxyProbeInFlight ||
      !this.options.detectSuggestedSystemProxy ||
      !this.state.blocked ||
      !isProxyConnectivityBlockReason(this.state.reason)
    ) {
      return
    }
    const revision = this.proxyRevision
    this.suggestedProxyProbeInFlight = true
    try {
      await probeSuggestedSystemProxyUpdate({
        failedEndpoint,
        detectSuggestedSystemProxy: this.options.detectSuggestedSystemProxy,
        state: () => this.state,
        isDisposed: () => this.disposed || this.proxyRevision !== revision,
        applySuggested: (sanitized) => {
          this.state = { ...this.state, suggestedSystemProxyUrl: sanitized }
          this.emit()
        }
      })
    } finally {
      this.suggestedProxyProbeInFlight = false
    }
  }

  dispose(): void {
    this.disposed = true
    this.timers.stopAll()
    this.listeners.clear()
  }
}
