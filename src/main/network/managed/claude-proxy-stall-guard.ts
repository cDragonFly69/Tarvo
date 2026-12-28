import type {
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import {
  classifyProxyDialError,
  DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS,
  isClaudeProxyProtectionEnabled,
  isProtectedClaudeHost,
  probeProxyProtocolResponsive,
  type ProxyLivenessResult
} from './claude-proxy-liveness-probe'

export {
  classifyProxyDialError,
  DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS,
  isClaudeProxyProtectionEnabled,
  isProtectedClaudeHost,
  probeProxyProtocolResponsive,
  type ProxyLivenessResult
}

export const DEFAULT_CLAUDE_PROXY_CONNECT_TIMEOUT_MS = 4_000
export const DEFAULT_CLAUDE_FIRST_BYTE_STALL_MS = 6_000
export const DEFAULT_CLAUDE_ACTIVE_PROBE_INTERVAL_MS = 3_000
export const DEFAULT_CLAUDE_RECOVERY_PROBE_INTERVAL_MS = 2_000
export const DEFAULT_CLAUDE_STALL_COOLDOWN_MS = 3_000

const CLAUDE_BLOCKED_USER_MESSAGE =
  '代理已断开或无流量，已自动拦住 Claude 请求以保护您的网络与隐私；恢复代理后即可继续。'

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

/**
 * Fail-closed circuit breaker & stall watchdog for protected Claude proxy traffic.
 * Immediately blocks new requests and cuts active tunnels when the upstream proxy stops,
 * closes its port, or blackholes traffic without returning any bytes, then auto-recovers
 * once the proxy becomes responsive again.
 */
export class ClaudeProxyStallGuard {
  readonly connectHandshakeTimeoutMs: number
  readonly firstByteStallTimeoutMs: number
  private readonly activeProbeIntervalMs: number
  private readonly recoveryProbeIntervalMs: number
  private readonly probeTimeoutMs: number
  private readonly stallCooldownMs: number
  private readonly now: () => number
  private readonly probeProxy: (proxyUrl: string, timeoutMs: number) => Promise<ProxyLivenessResult>

  private state: ClaudeProxyGuardState = {
    blocked: false,
    reason: null,
    proxyEndpoint: null,
    blockedAt: null,
    recoveredAt: null,
    blockedRequestCount: 0
  }
  private activeClaudeConnections = 0
  private activeTimer: ReturnType<typeof setInterval> | null = null
  private recoveryTimer: ReturnType<typeof setInterval> | null = null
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
    return { ...this.state }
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

  assertAllowed(): void {
    if (!this.state.blocked) {
      return
    }
    this.state = { ...this.state, blockedRequestCount: this.state.blockedRequestCount + 1 }
    this.emit()
    throw new TavroShieldBlockedError('SHIELD_PROXY_UNREACHABLE', CLAUDE_BLOCKED_USER_MESSAGE)
  }

  trip(reason: ClaudeProxyBlockReason, proxyEndpoint: string | null): void {
    if (this.disposed || !this.options.isProtectionEnabled()) {
      return
    }
    const now = this.now()
    const wasBlocked = this.state.blocked
    if (reason === 'proxy-stalled') {
      this.cooldownUntil = Math.max(this.cooldownUntil, now + this.stallCooldownMs)
    }
    this.state = {
      blocked: true,
      reason,
      proxyEndpoint: proxyEndpoint ?? this.state.proxyEndpoint,
      blockedAt: wasBlocked ? this.state.blockedAt : now,
      recoveredAt: this.state.recoveredAt,
      blockedRequestCount: this.state.blockedRequestCount + (wasBlocked ? 0 : 1)
    }
    this.stopTimer('active')
    this.startTimer('recovery')
    if (!wasBlocked) {
      this.options.onTrip(this.snapshot())
    }
    this.emit()
  }

  reportConnectionError(error: unknown, proxyEndpoint: string | null): boolean {
    const reason = classifyProxyDialError(error)
    if (!reason) {
      return false
    }
    this.trip(reason, proxyEndpoint)
    return true
  }

  reportFirstByteStall(proxyEndpoint: string | null): void {
    this.trip('proxy-stalled', proxyEndpoint)
  }

  /** Verifies whether the local proxy is still responsive before treating a slow HTTP response as a stall. */
  async probeCurrentProxyResponsive(proxyEndpoint?: string | null): Promise<boolean> {
    const endpoint = proxyEndpoint ?? (await this.options.resolveProxyEndpoint().catch(() => null))
    if (!endpoint) {
      return false
    }
    const result = await this.probeProxy(endpoint, this.probeTimeoutMs).catch(
      (): ProxyLivenessResult => ({ responsive: false, error: 'PROBE_FAILED' })
    )
    return result.responsive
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
      this.startTimer('active')
      return
    }
    this.stopTimer('active')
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
      const probe = await this.probeProxy(endpoint, this.probeTimeoutMs).catch(
        (): ProxyLivenessResult => ({ responsive: false, error: 'PROBE_FAILED' })
      )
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
      const probe = await this.probeProxy(endpoint, this.probeTimeoutMs).catch(
        (): ProxyLivenessResult => ({ responsive: false, error: 'PROBE_FAILED' })
      )
      if (!this.disposed && !this.state.blocked && !probe.responsive) {
        this.trip(probe.error === 'ETIMEDOUT' ? 'proxy-stalled' : 'proxy-unreachable', endpoint)
      }
    } finally {
      this.probeInFlight = false
    }
  }

  private clearBlock(recoveredEndpoint?: string): void {
    this.stopTimer('recovery')
    if (!this.state.blocked) {
      return
    }
    this.cooldownUntil = 0
    this.state = {
      blocked: false,
      reason: null,
      proxyEndpoint: recoveredEndpoint ?? this.state.proxyEndpoint,
      blockedAt: null,
      recoveredAt: this.now(),
      blockedRequestCount: 0
    }
    if (this.activeClaudeConnections > 0 && this.options.isProtectionEnabled()) {
      this.startTimer('active')
    }
    this.emit()
  }

  private startTimer(kind: 'active' | 'recovery'): void {
    if (this.disposed) {
      return
    }
    if (kind === 'active' && !this.activeTimer) {
      this.activeTimer = setInterval(() => {
        if (this.activeClaudeConnections > 0) {
          void this.runSingleLivenessCheck()
        }
      }, this.activeProbeIntervalMs)
      this.activeTimer.unref?.()
    } else if (kind === 'recovery' && !this.recoveryTimer) {
      this.recoveryTimer = setInterval(() => {
        void this.checkRecoveryNow(false)
      }, this.recoveryProbeIntervalMs)
      this.recoveryTimer.unref?.()
    }
  }

  private stopTimer(kind: 'active' | 'recovery'): void {
    if (kind === 'active' && this.activeTimer) {
      clearInterval(this.activeTimer)
      this.activeTimer = null
    } else if (kind === 'recovery' && this.recoveryTimer) {
      clearInterval(this.recoveryTimer)
      this.recoveryTimer = null
    }
  }

  dispose(): void {
    this.disposed = true
    this.stopTimer('active')
    this.stopTimer('recovery')
    this.listeners.clear()
  }
}
