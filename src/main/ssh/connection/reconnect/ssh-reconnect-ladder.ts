import { MIN_SSH_RELAY_GRACE_PERIOD_SECONDS } from '../../../../shared/remote-runtime/ssh/ssh-types'
import {
  createInitialLadderState,
  ladderMarkAttemptFailedViaRust,
  ladderMarkConnectedViaRust,
  ladderNextViaRust,
  ladderResetViaRust,
  type RustSshReconnectDecision,
  type RustSshReconnectLadderState
} from '../../config/rust-remote-ssh-scheduler-bridge'
import { CONNECT_TIMEOUT_MS, RECONNECT_BACKOFF_MS } from '../ssh-connection-timing'

// A connection that held this long is treated as healthy, so the next drop restarts the delay ladder.
export const STABLE_CONNECTION_MS = 60_000
// Existing-relay attach and one bounded PTY reattach attempt each allow 10s.
export const RELAY_REESTABLISH_BUDGET_MS = 20_000

/** Cap flap delay within minimum relay grace after handshake/reattach budgets, or retry could arrive after relay shutdown destroys PTYs. */
export const FLAP_DELAY_CAP_MS = (() => {
  const budgetMs =
    MIN_SSH_RELAY_GRACE_PERIOD_SECONDS * 1000 - CONNECT_TIMEOUT_MS - RELAY_REESTABLISH_BUDGET_MS
  const fitting = RECONNECT_BACKOFF_MS.filter((delayMs) => delayMs < budgetMs)
  return fitting.length > 0 ? Math.max(...fitting) : RECONNECT_BACKOFF_MS[0]
})()

export type SshReconnectDecision = RustSshReconnectDecision

/** Advance delay for every retry, but count only failed handshakes toward give-up; flapping successful connects still back off without exhausting failures. */
export class SshReconnectLadder {
  private state: RustSshReconnectLadderState = createInitialLadderState()

  constructor(private readonly executable?: string) {}

  next(nowMs: number): SshReconnectDecision {
    const result = ladderNextViaRust(this.state, nowMs, this.executable)
    this.state = result.state
    return result.decision
  }

  get failedAttemptStreak(): number {
    return this.state.consecutiveFailedAttempts
  }

  markConnected(nowMs: number): void {
    this.state = ladderMarkConnectedViaRust(this.state, nowMs, this.executable)
  }

  markAttemptFailed(): void {
    this.state = ladderMarkAttemptFailedViaRust(this.state, this.executable)
  }

  reset(): void {
    this.state = ladderResetViaRust(this.executable)
  }
}
