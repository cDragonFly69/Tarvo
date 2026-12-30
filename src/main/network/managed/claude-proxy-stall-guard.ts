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
  runEgressAllowanceCheck,
  runGuardRecoveryProbe,
  runSingleProxyLivenessProbe,
  runSystemResumeProbe
} from './claude-proxy-guard-helpers'
import { CLAUDE_EGRESS_ANOMALY_TTL_MS } from './claude-egress-guard'
import { ClaudeProxyGuardStateBase } from './claude-proxy-stall-guard-core'

export * from './claude-proxy-blocked-log'
export * from './claude-proxy-liveness-probe'

/** Fail-closed circuit breaker & stall watchdog for protected Claude proxy traffic. */
export class ClaudeProxyStallGuard extends ClaudeProxyGuardStateBase {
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
    this.assertAllowed(context)
  }

  trip(
    cause: ClaudeProxyBlockReason,
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext,
    extra?: { egressDetail?: ClaudeEgressAlertDetail | null }
  ): void {
    if (this.disposed || !this.options.isProtectionEnabled()) {
      return
    }
    // Nothing else explains the pause while strict proxy is off.
    const reason = this.options.isStrictProxyMissing?.() ? 'strict-proxy-off' : cause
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
    if (reason === 'strict-proxy-off') {
      this.state = { ...this.state, suggestedSystemProxyUrl: null }
    }
    if (reason === 'system-suspending' || reason === 'strict-proxy-off') {
      this.timers.stop('recovery')
    } else {
      this.startRecoveryTimer(egressReason)
      if (!egressReason) {
        void this.refreshSuggestedSystemProxy(tripped.sanitizedEndpoint ?? this.state.proxyEndpoint)
      }
    }
    if (!wasBlocked) {
      this.options.onTrip(this.snapshot())
    }
    this.emit()
  }

  async trustCurrentEgress(): Promise<ClaudeProxyGuardState> {
    if (this.recoveryInFlight) {
      await this.recoveryInFlight
    }
    if (!this.cfg.egressGuard || !canTrustEgressBlockReason(this.state.reason)) {
      return this.snapshot()
    }
    this.cfg.egressGuard.invalidateCache()
    return this.checkRecoveryNow(true, true)
  }

  handleSystemSuspend(): void {
    if (this.disposed) {
      return
    }
    this.suspendEpoch += 1
    this.systemSuspending = true
    this.cfg.egressGuard?.interruptObservation()
    this.cfg.egressGuard?.invalidateCache()
    this.timers.stopAll()
    if (this.options.isProtectionEnabled()) {
      this.trip('system-suspending', this.state.proxyEndpoint)
    }
  }

  async handleSystemResume(): Promise<ClaudeProxyGuardState> {
    const epoch = this.suspendEpoch
    await runSystemResumeProbe({
      egressGuard: this.cfg.egressGuard,
      getEgressPolicy: this.options.getEgressPolicy,
      isDisposed: () => this.disposed,
      isStale: () => this.suspendEpoch !== epoch,
      isProtectionEnabled: this.options.isProtectionEnabled,
      resolveProxyEndpoint: this.options.resolveProxyEndpoint,
      runProbe: (ep) => this.runProbe(ep),
      clearSuspending: () => {
        this.systemSuspending = false
      },
      clearBlock: (ep) => this.clearBlockState(ep, () => this.startActiveTimer()),
      trip: (r, ep, extra) => this.trip(r, ep, undefined, extra)
    })
    return this.snapshot()
  }

  private startRecoveryTimer(egressReason: boolean): void {
    const ms = egressReason
      ? (this.options.recoveryProbeIntervalMs ?? CLAUDE_EGRESS_ANOMALY_TTL_MS)
      : this.cfg.recoveryMs
    this.timers.start('recovery', ms, () => {
      void this.checkRecoveryNow(false)
    })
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
    if (this.enforceStrictProxy()) {
      return
    }
    if (!this.options.isProtectionEnabled()) {
      this.clearBlockState(undefined, () => this.startActiveTimer())
      return
    }
    if (this.state.reason === 'strict-proxy-off') {
      // Strict proxy is back on, but Claude waits until the proxy itself answers.
      this.trip('proxy-unreachable', null)
    }
    if (this.state.blocked && !this.systemSuspending) {
      void this.checkRecoveryNow(true)
    }
  }

  async checkRecoveryNow(
    ignoreCooldown = true,
    confirmStable = false
  ): Promise<ClaudeProxyGuardState> {
    if (this.disposed || this.systemSuspending || this.enforceStrictProxy()) {
      return this.snapshot()
    }
    if (!this.options.isProtectionEnabled()) {
      this.clearBlockState(undefined, () => this.startActiveTimer())
      return this.snapshot()
    }
    if (this.recoveryInFlight) {
      return this.recoveryInFlight
    }
    if (this.probeInFlight && ignoreCooldown && this.livenessProbePromise) {
      await this.livenessProbePromise
      return this.checkRecoveryNow(ignoreCooldown, confirmStable)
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
          confirmStable,
          currentReason: this.state.reason,
          isStillBlocked: () => !this.disposed && !this.systemSuspending && this.state.blocked,
          onNeedsSuggestedProxy: (f) => {
            this.cfg.egressGuard?.interruptObservation()
            const detail = this.state.egressDetail
            if (this.state.reason && detail?.currentIpStableSince != null) {
              this.setEgressBlockedDetail(this.state.reason, {
                ...detail,
                currentIpStableSince: null,
                stableElapsedMs: 0
              })
            }
            this.startRecoveryTimer(false)
            void this.refreshSuggestedSystemProxy(f ?? this.state.proxyEndpoint)
          },
          onEgressStillBlocked: (reason, detail) => {
            this.setEgressBlockedDetail(reason, detail)
            this.startRecoveryTimer(isEgressBlockReason(reason))
          },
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
    const run = runSingleProxyLivenessProbe({
      resolveProxyEndpoint: this.options.resolveProxyEndpoint,
      runProbe: (ep) => this.runProbe(ep),
      egressGuard: this.cfg.egressGuard,
      getEgressPolicy: this.options.getEgressPolicy,
      isStillOpen: () => !this.disposed && !this.state.blocked,
      trip: (r, ep, egressDetail) => this.trip(r, ep, undefined, { egressDetail })
    }).finally(() => {
      this.probeInFlight = false
      this.livenessProbePromise = null
    })
    this.livenessProbePromise = run
    return run
  }
}
