import type {
  ClaudeEgressAlertDetail,
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import {
  applyTripToGuardState,
  CLAUDE_BLOCKED_USER_MESSAGE,
  plainBlockReasonMessage,
  type ClaudeBlockedRequestContext
} from './claude-proxy-blocked-log'
import {
  canTrustEgressBlockReason,
  isEgressBlockReason,
  isProxyConnectivityBlockReason,
  probeSuggestedSystemProxyUpdate,
  runEgressAllowanceCheck,
  runGuardRecoveryProbe,
  runSingleProxyLivenessProbe,
  runSystemResumeProbe
} from './claude-proxy-guard-helpers'
import { classifyProxyDialError } from './claude-proxy-liveness-probe'
import { ClaudeProxyGuardStateBase } from './claude-proxy-stall-guard-core'

export * from './claude-proxy-blocked-log'
export * from './claude-proxy-liveness-probe'

/** Fail-closed circuit breaker & stall watchdog for protected Claude proxy traffic. */
export class ClaudeProxyStallGuard extends ClaudeProxyGuardStateBase {
  assertAllowed(context?: ClaudeBlockedRequestContext): void {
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

  async assertEgressAllowed(
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext
  ): Promise<void> {
    this.assertAllowed(context)
    if (
      this.disposed ||
      !this.cfg.egressGuard ||
      !proxyEndpoint ||
      !this.options.isProtectionEnabled()
    ) {
      return
    }
    await runEgressAllowanceCheck({
      egressGuard: this.cfg.egressGuard,
      proxyEndpoint,
      context,
      getEgressPolicy: this.options.getEgressPolicy,
      onTrip: (r, ep, ctx, detail) => this.trip(r, ep, ctx, { egressDetail: detail })
    })
  }

  trip(
    reason: ClaudeProxyBlockReason,
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext,
    extra?: { egressDetail?: ClaudeEgressAlertDetail | null }
  ): void {
    if (this.disposed || !this.options.isProtectionEnabled()) {
      return
    }
    const now = this.cfg.now()
    const wasBlocked = this.state.blocked
    if (reason === 'proxy-stalled') {
      this.cooldownUntil = Math.max(this.cooldownUntil, now + this.cfg.cooldownMs)
    }
    const egressReason = isEgressBlockReason(reason)
    const tripped = applyTripToGuardState(this.state, {
      reason,
      proxyEndpoint,
      now,
      wasBlocked,
      egressDetail: egressReason ? (extra?.egressDetail ?? this.state.egressDetail ?? null) : null
    })
    this.state = tripped.state
    if (context) {
      this.appendBlockedEntry(reason, {
        ...context,
        proxyUrl: context.proxyUrl ?? tripped.sanitizedEndpoint ?? this.state.proxyEndpoint
      })
    }
    this.timers.stop('active')
    if (reason === 'system-suspending' || egressReason) {
      this.timers.stop('recovery')
    } else {
      this.timers.start('recovery', this.cfg.recoveryMs, () => {
        void this.checkRecoveryNow(false)
      })
      void this.refreshSuggestedSystemProxy(tripped.sanitizedEndpoint ?? this.state.proxyEndpoint)
    }
    if (!wasBlocked) {
      this.options.onTrip(this.snapshot())
    }
    this.emit()
  }

  private async refreshSuggestedSystemProxy(failedEndpoint: string | null): Promise<void> {
    if (
      this.disposed ||
      this.suggestedProxyProbeInFlight ||
      !this.options.detectSuggestedSystemProxy ||
      !this.state.blocked ||
      !isProxyConnectivityBlockReason(this.state.reason)
    ) {
      return
    }
    this.suggestedProxyProbeInFlight = true
    try {
      await probeSuggestedSystemProxyUpdate({
        failedEndpoint,
        detectSuggestedSystemProxy: this.options.detectSuggestedSystemProxy,
        state: () => this.state,
        isDisposed: () => this.disposed,
        applySuggested: (sanitized) => {
          this.state = { ...this.state, suggestedSystemProxyUrl: sanitized }
          this.emit()
        }
      })
    } finally {
      this.suggestedProxyProbeInFlight = false
    }
  }

  trustCurrentEgress(): ClaudeProxyGuardState {
    if (this.disposed) {
      return this.snapshot()
    }
    this.cfg.egressGuard?.trustCurrentEgress('claude', {
      ip: this.state.egressDetail?.currentIp,
      country: this.state.egressDetail?.currentCountry,
      proxyUrl: this.state.proxyEndpoint
    })
    if (
      this.state.blocked &&
      !this.systemSuspending &&
      canTrustEgressBlockReason(this.state.reason)
    ) {
      this.clearBlockState(undefined, () => this.startActiveTimer())
      return this.snapshot()
    }
    this.emit()
    return this.snapshot()
  }

  handleSystemSuspend(): void {
    if (this.disposed) {
      return
    }
    this.systemSuspending = true
    this.cfg.egressGuard?.invalidateCache()
    this.timers.stopAll()
    if (this.options.isProtectionEnabled()) {
      this.trip('system-suspending', this.state.proxyEndpoint)
    }
  }

  async handleSystemResume(): Promise<ClaudeProxyGuardState> {
    await runSystemResumeProbe({
      egressGuard: this.cfg.egressGuard,
      isDisposed: () => this.disposed,
      isProtectionEnabled: this.options.isProtectionEnabled,
      resolveProxyEndpoint: this.options.resolveProxyEndpoint,
      runProbe: (ep) => this.runProbe(ep),
      clearSuspending: () => {
        this.systemSuspending = false
      },
      clearBlock: (ep) => this.clearBlockState(ep, () => this.startActiveTimer()),
      trip: (r, ep) => this.trip(r, ep)
    })
    return this.snapshot()
  }

  reportConnectionError(
    error: unknown,
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext
  ): boolean {
    const reason = classifyProxyDialError(error)
    if (!reason) {
      return false
    }
    this.trip(reason, proxyEndpoint, context)
    return true
  }

  reportFirstByteStall(proxyEndpoint: string | null, context?: ClaudeBlockedRequestContext): void {
    this.trip('proxy-stalled', proxyEndpoint, context)
  }

  private startActiveTimer(): void {
    this.timers.start('active', this.cfg.activeMs, () => {
      if (this.activeClaudeConnections > 0) {
        void this.runSingleLivenessCheck()
      }
    })
  }

  setActiveClaudeConnections(count: number): void {
    const previous = this.activeClaudeConnections
    this.activeClaudeConnections = Math.max(0, count)
    if (this.disposed) {
      return
    }
    if (
      this.activeClaudeConnections > 0 &&
      !this.state.blocked &&
      this.options.isProtectionEnabled()
    ) {
      this.startActiveTimer()
      return
    }
    this.timers.stop('active')
    if (previous > 0 && this.activeClaudeConnections === 0 && !this.state.blocked) {
      void this.runSingleLivenessCheck()
    }
  }

  onProxyConfigChanged(): void {
    this.cooldownUntil = 0
    this.cfg.egressGuard?.invalidateCache()
    if (!this.options.isProtectionEnabled()) {
      this.clearBlockState(undefined, () => this.startActiveTimer())
      return
    }
    if (this.state.blocked && !this.systemSuspending) {
      void this.checkRecoveryNow(true)
    }
  }

  async checkRecoveryNow(ignoreCooldown = true): Promise<ClaudeProxyGuardState> {
    if (this.disposed || this.systemSuspending) {
      return this.snapshot()
    }
    if (!this.options.isProtectionEnabled()) {
      this.clearBlockState(undefined, () => this.startActiveTimer())
      return this.snapshot()
    }
    if (this.recoveryInFlight) {
      return this.recoveryInFlight
    }
    if (
      !this.state.blocked ||
      (!ignoreCooldown && this.cfg.now() < this.cooldownUntil) ||
      this.probeInFlight
    ) {
      return this.snapshot()
    }
    this.probeInFlight = true
    const run = (async (): Promise<ClaudeProxyGuardState> => {
      try {
        await runGuardRecoveryProbe({
          resolveProxyEndpoint: this.options.resolveProxyEndpoint,
          runProbe: (ep) => this.runProbe(ep),
          egressGuard: this.cfg.egressGuard,
          getEgressPolicy: this.options.getEgressPolicy,
          currentReason: this.state.reason,
          isStillBlocked: () => !this.disposed && this.state.blocked,
          onNeedsSuggestedProxy: (f) => {
            void this.refreshSuggestedSystemProxy(f ?? this.state.proxyEndpoint)
          },
          onEgressStillBlocked: (reason, detail) => this.setEgressBlockedDetail(reason, detail),
          onRecovered: (ep) => this.clearBlockState(ep, () => this.startActiveTimer())
        })
        return this.snapshot()
      } finally {
        this.probeInFlight = false
        this.recoveryInFlight = null
      }
    })()
    this.recoveryInFlight = run
    return run
  }

  private async runSingleLivenessCheck(): Promise<void> {
    if (
      this.disposed ||
      this.probeInFlight ||
      this.state.blocked ||
      !this.options.isProtectionEnabled()
    ) {
      return
    }
    this.probeInFlight = true
    try {
      await runSingleProxyLivenessProbe({
        resolveProxyEndpoint: this.options.resolveProxyEndpoint,
        runProbe: (ep) => this.runProbe(ep),
        isStillOpen: () => !this.disposed && !this.state.blocked,
        trip: (r, ep) => this.trip(r, ep)
      })
    } finally {
      this.probeInFlight = false
    }
  }
}
