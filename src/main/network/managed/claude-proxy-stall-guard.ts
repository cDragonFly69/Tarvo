import type {
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import {
  applyBlockedRequestToGuardState,
  applyClearBlockedLogToGuardState,
  applyClearBlockToGuardState,
  applyTripToGuardState,
  CLAUDE_BLOCKED_USER_MESSAGE,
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
import {
  classifyProxyDialError,
  DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS,
  probeProxyProtocolResponsive,
  type ProxyLivenessResult
} from './claude-proxy-liveness-probe'

export * from './claude-proxy-blocked-log'
export * from './claude-proxy-liveness-probe'

/** Fail-closed circuit breaker & stall watchdog for protected Claude proxy traffic. */
export class ClaudeProxyStallGuard {
  readonly connectHandshakeTimeoutMs: number
  readonly firstByteStallTimeoutMs: number
  private readonly activeProbeIntervalMs: number
  private readonly recoveryProbeIntervalMs: number
  private readonly probeTimeoutMs: number
  private readonly stallCooldownMs: number
  private readonly now: () => number
  private readonly probeProxy: (proxyUrl: string, timeoutMs: number) => Promise<ProxyLivenessResult>

  private state: ClaudeProxyGuardState = createInitialClaudeProxyGuardState()
  private blockedEntrySeq = 0
  private activeClaudeConnections = 0
  private readonly timers = new GuardPollTimers()
  private probeInFlight = false
  private cooldownUntil = 0
  private disposed = false
  private readonly listeners = new Set<(state: ClaudeProxyGuardState) => void>()

  constructor(private readonly options: ClaudeProxyStallGuardOptions) {
    this.connectHandshakeTimeoutMs =
      options.connectHandshakeTimeoutMs ?? DEFAULT_CLAUDE_PROXY_CONNECT_TIMEOUT_MS
    this.firstByteStallTimeoutMs =
      options.firstByteStallTimeoutMs ?? DEFAULT_CLAUDE_FIRST_BYTE_STALL_MS
    this.activeProbeIntervalMs =
      options.activeProbeIntervalMs ?? DEFAULT_CLAUDE_ACTIVE_PROBE_INTERVAL_MS
    this.recoveryProbeIntervalMs =
      options.recoveryProbeIntervalMs ?? DEFAULT_CLAUDE_RECOVERY_PROBE_INTERVAL_MS
    this.probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS
    this.stallCooldownMs = options.stallCooldownMs ?? DEFAULT_CLAUDE_STALL_COOLDOWN_MS
    this.now = options.now ?? (() => Date.now())
    this.probeProxy = options.probeProxy ?? probeProxyProtocolResponsive
  }

  snapshot(): ClaudeProxyGuardState {
    return { ...this.state, recentBlockedRequests: this.state.recentBlockedRequests.slice() }
  }

  isBlocked(): boolean {
    return this.state.blocked
  }

  subscribe(listener: (state: ClaudeProxyGuardState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    const snap = this.snapshot()
    for (const listener of this.listeners) {
      try {
        listener(snap)
      } catch {
        // Never allow a listener error to break network guard transitions.
      }
    }
  }

  private appendBlockedEntry(
    reasonCode: ClaudeProxyBlockReason,
    context: ClaudeBlockedRequestContext
  ): void {
    const timestamp = this.now()
    this.state = applyBlockedRequestToGuardState(this.state, {
      id: `blk-${timestamp}-${++this.blockedEntrySeq}`,
      timestamp,
      reasonCode,
      context
    })
  }

  assertAllowed(context?: ClaudeBlockedRequestContext): void {
    if (!this.state.blocked) {
      return
    }
    this.state = { ...this.state, blockedRequestCount: this.state.blockedRequestCount + 1 }
    if (context) {
      this.appendBlockedEntry(this.state.reason ?? 'proxy-unreachable', context)
    }
    this.emit()
    throw new TavroShieldBlockedError('SHIELD_PROXY_UNREACHABLE', CLAUDE_BLOCKED_USER_MESSAGE)
  }

  trip(
    reason: ClaudeProxyBlockReason,
    proxyEndpoint: string | null,
    context?: ClaudeBlockedRequestContext
  ): void {
    if (this.disposed || !this.options.isProtectionEnabled()) {
      return
    }
    const now = this.now()
    const wasBlocked = this.state.blocked
    if (reason === 'proxy-stalled') {
      this.cooldownUntil = Math.max(this.cooldownUntil, now + this.stallCooldownMs)
    }
    const tripped = applyTripToGuardState(this.state, { reason, proxyEndpoint, now, wasBlocked })
    this.state = tripped.state
    if (context) {
      this.appendBlockedEntry(reason, {
        ...context,
        proxyUrl: context.proxyUrl ?? tripped.sanitizedEndpoint ?? this.state.proxyEndpoint
      })
    }
    this.timers.stop('active')
    this.timers.start('recovery', this.recoveryProbeIntervalMs, () => {
      void this.checkRecoveryNow(false)
    })
    if (!wasBlocked) {
      this.options.onTrip(this.snapshot())
    }
    this.emit()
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
      host: input.host,
      port: input.port,
      kind: 'tunnel_cut',
      method: input.method,
      proxyUrl: input.proxyUrl ?? this.state.proxyEndpoint
    })
    this.emit()
  }

  clearBlockedLog(): ClaudeProxyGuardState {
    this.state = applyClearBlockedLogToGuardState(this.state)
    this.emit()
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

  private runProbe(endpoint: string): Promise<ProxyLivenessResult> {
    return this.probeProxy(endpoint, this.probeTimeoutMs).catch((): ProxyLivenessResult => ({
      responsive: false,
      error: 'PROBE_FAILED'
    }))
  }

  private startActiveTimer(): void {
    this.timers.start('active', this.activeProbeIntervalMs, () => {
      if (this.activeClaudeConnections > 0) {
        void this.runSingleLivenessCheck()
      }
    })
  }

  async probeCurrentProxyResponsive(proxyEndpoint?: string | null): Promise<boolean> {
    const endpoint = proxyEndpoint ?? (await this.options.resolveProxyEndpoint().catch(() => null))
    return endpoint ? (await this.runProbe(endpoint)).responsive : false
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
    if (!this.options.isProtectionEnabled()) {
      this.clearBlock()
      return
    }
    if (this.state.blocked) {
      void this.checkRecoveryNow(true)
    }
  }

  async checkRecoveryNow(ignoreCooldown = true): Promise<ClaudeProxyGuardState> {
    if (this.disposed) {
      return this.snapshot()
    }
    if (!this.options.isProtectionEnabled()) {
      this.clearBlock()
      return this.snapshot()
    }
    if (
      !this.state.blocked ||
      (!ignoreCooldown && this.now() < this.cooldownUntil) ||
      this.probeInFlight
    ) {
      return this.snapshot()
    }
    this.probeInFlight = true
    try {
      const endpoint = await this.options.resolveProxyEndpoint().catch(() => null)
      if (this.disposed || !this.state.blocked || !endpoint) {
        return this.snapshot()
      }
      const probe = await this.runProbe(endpoint)
      if (!this.disposed && this.state.blocked && probe.responsive) {
        this.clearBlock(endpoint)
      }
      return this.snapshot()
    } finally {
      this.probeInFlight = false
    }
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
      const endpoint = await this.options.resolveProxyEndpoint().catch(() => null)
      if (this.disposed || this.state.blocked) {
        return
      }
      if (!endpoint) {
        this.trip('proxy-missing', null)
        return
      }
      const probe = await this.runProbe(endpoint)
      if (!this.disposed && !this.state.blocked && !probe.responsive) {
        this.trip(probe.error === 'ETIMEDOUT' ? 'proxy-stalled' : 'proxy-unreachable', endpoint)
      }
    } finally {
      this.probeInFlight = false
    }
  }

  private clearBlock(recoveredEndpoint?: string): void {
    this.timers.stop('recovery')
    if (!this.state.blocked) {
      return
    }
    this.cooldownUntil = 0
    this.state = applyClearBlockToGuardState(this.state, this.now(), recoveredEndpoint)
    if (this.activeClaudeConnections > 0 && this.options.isProtectionEnabled()) {
      this.startActiveTimer()
    }
    this.emit()
  }

  dispose(): void {
    this.disposed = true
    this.timers.stopAll()
    this.listeners.clear()
  }
}
