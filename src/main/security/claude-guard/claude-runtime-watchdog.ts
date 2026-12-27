import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type {
  ClaudeGuardAlert,
  ClaudeGuardWatchdogSnapshot
} from '../../../shared/security/claude-guard-types'
import {
  detectSameIpMultiAccountConcurrency,
  isPrivateOrLoopbackIp,
  parseLsofDirectPublicConnections,
  type ActiveClaudeSessionInfo,
  type DirectPublicConnection,
  type SameIpConcurrencyFinding
} from './claude-runtime-watchdog-probes'

export {
  detectSameIpMultiAccountConcurrency,
  isPrivateOrLoopbackIp,
  parseLsofDirectPublicConnections,
  type ActiveClaudeSessionInfo,
  type DirectPublicConnection,
  type SameIpConcurrencyFinding
}

const execFileAsync = promisify(execFile)

export const CLAUDE_WATCHDOG_INTERVAL_MS = 25_000
export const CLAUDE_WATCHDOG_LSOF_TIMEOUT_MS = 1_500

export type ClaudeRuntimeWatchdogDeps = {
  getActiveClaudeSessions: () => ActiveClaudeSessionInfo[]
  runLsof?: () => Promise<string>
  platform?: NodeJS.Platform
  intervalMs?: number
  now?: () => number
  onUpdate?: (snapshot: ClaudeGuardWatchdogSnapshot) => void
}

async function defaultRunLsof(): Promise<string> {
  const { stdout } = await execFileAsync(
    'lsof',
    ['-nP', '-c', 'claude', '-iTCP', '-sTCP:ESTABLISHED'],
    {
      timeout: CLAUDE_WATCHDOG_LSOF_TIMEOUT_MS,
      maxBuffer: 256 * 1024
    }
  )
  return stdout
}

/**
 * Lightweight runtime monitor that only polls (every 25s) when the window is visible AND at least
 * one Claude session is active. Automatically pauses its unref'd timer when hidden or idle.
 */
export class ClaudeRuntimeWatchdog {
  private readonly deps: {
    getActiveClaudeSessions: () => ActiveClaudeSessionInfo[]
    runLsof: () => Promise<string>
    platform: NodeJS.Platform
    intervalMs: number
    now: () => number
    onUpdate?: (snapshot: ClaudeGuardWatchdogSnapshot) => void
  }

  private windowVisible = false
  private disposed = false
  private timer: ReturnType<typeof setInterval> | null = null
  private inFlight = false
  private activeClaudeSessionCount = 0
  private alerts: ClaudeGuardAlert[] = []
  private checkedAt: number | null = null

  constructor(deps: ClaudeRuntimeWatchdogDeps) {
    this.deps = {
      getActiveClaudeSessions: deps.getActiveClaudeSessions,
      runLsof: deps.runLsof ?? defaultRunLsof,
      platform: deps.platform ?? process.platform,
      intervalMs: Math.max(50, deps.intervalMs ?? CLAUDE_WATCHDOG_INTERVAL_MS),
      now: deps.now ?? Date.now,
      onUpdate: deps.onUpdate
    }
  }

  getSnapshot(): ClaudeGuardWatchdogSnapshot {
    return {
      running: this.timer !== null,
      activeClaudeSessionCount: this.activeClaudeSessionCount,
      alerts: this.alerts.map((alert) => ({ ...alert })),
      checkedAt: this.checkedAt
    }
  }

  isTimerRunning(): boolean {
    return this.timer !== null
  }

  setWindowVisible(visible: boolean): void {
    if (this.disposed) {
      return
    }
    const changed = this.windowVisible !== visible
    this.windowVisible = visible
    if (!visible) {
      this.stopTimer()
      return
    }
    const sessions = this.safeReadSessions()
    this.activeClaudeSessionCount = sessions.length
    if (sessions.length === 0) {
      this.stopTimer()
      return
    }
    this.startTimer()
    if (changed) {
      void this.runCheck()
    }
  }

  /** Called when Claude session activity changes so an already-visible window can resume or pause. */
  syncActivity(): void {
    if (this.disposed || !this.windowVisible) {
      this.stopTimer()
      return
    }
    const sessions = this.safeReadSessions()
    this.activeClaudeSessionCount = sessions.length
    if (sessions.length === 0) {
      this.stopTimer()
      if (this.alerts.length > 0) {
        this.alerts = []
        this.emit()
      }
      return
    }
    const wasStopped = this.timer === null
    this.startTimer()
    if (wasStopped) {
      void this.runCheck()
    }
  }

  async runCheck(): Promise<ClaudeGuardWatchdogSnapshot> {
    if (this.disposed || !this.windowVisible) {
      this.stopTimer()
      return this.getSnapshot()
    }
    if (this.inFlight) {
      return this.getSnapshot()
    }
    const sessions = this.safeReadSessions()
    this.activeClaudeSessionCount = sessions.length
    if (sessions.length === 0) {
      this.stopTimer()
      if (this.alerts.length > 0) {
        this.alerts = []
        this.checkedAt = this.deps.now()
        this.emit()
      }
      return this.getSnapshot()
    }

    this.inFlight = true
    try {
      const nextAlerts: ClaudeGuardAlert[] = []
      const now = this.deps.now()

      if (this.deps.platform === 'darwin') {
        try {
          const stdout = await this.deps.runLsof()
          const directConnections = parseLsofDirectPublicConnections(stdout)
          if (directConnections.length > 0) {
            nextAlerts.push({
              kind: 'direct-bypass',
              detectedAt: now,
              count: directConnections.length
            })
          }
        } catch {
          // Non-zero exit (no matching sockets) or timeout is non-fatal.
        }
      }

      const sameIp = detectSameIpMultiAccountConcurrency(sessions)
      if (sameIp) {
        nextAlerts.push({
          kind: 'same-ip-multi-account',
          detectedAt: now,
          count: sameIp.accountCount
        })
      }

      if (this.disposed || !this.windowVisible) {
        return this.getSnapshot()
      }

      const signatureChanged = alertSignature(this.alerts) !== alertSignature(nextAlerts)
      this.alerts = nextAlerts
      this.checkedAt = now
      if (signatureChanged) {
        this.emit()
      }
      return this.getSnapshot()
    } finally {
      this.inFlight = false
    }
  }

  dispose(): void {
    this.disposed = true
    this.windowVisible = false
    this.stopTimer()
  }

  private safeReadSessions(): ActiveClaudeSessionInfo[] {
    try {
      return this.deps.getActiveClaudeSessions()
    } catch {
      return []
    }
  }

  private startTimer(): void {
    if (this.timer || this.disposed) {
      return
    }
    this.timer = setInterval(() => {
      void this.runCheck()
    }, this.deps.intervalMs)
    this.timer.unref?.()
  }

  private stopTimer(): void {
    if (!this.timer) {
      return
    }
    clearInterval(this.timer)
    this.timer = null
  }

  private emit(): void {
    this.deps.onUpdate?.(this.getSnapshot())
  }
}

function alertSignature(alerts: readonly ClaudeGuardAlert[]): string {
  return alerts.map((alert) => `${alert.kind}:${alert.count}`).join('|')
}
