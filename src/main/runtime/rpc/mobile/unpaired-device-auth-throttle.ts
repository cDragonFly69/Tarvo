// Registry loss (pre-v1.4.106 pairing-path bug) caused silent repeated 4001 refusals; signal once per runtime only after a burst, not stray probes.
import {
  recordUnpairedDeviceAuthFailureViaRust,
  type RustUnpairedDeviceAuthThrottleState
} from './rust-mobile-auth-budget-bridge'

const DEFAULT_FAILURE_THRESHOLD = 3
const DEFAULT_WINDOW_MS = 60_000

export type UnpairedDeviceAuthThrottleOptions = {
  onTrigger: () => void
  // Failures within windowMs needed before onTrigger fires (default 3 in 60s).
  failureThreshold?: number
  windowMs?: number
  now?: () => number
}

export class UnpairedDeviceAuthThrottle {
  private readonly onTrigger: () => void
  private readonly now: () => number
  private state: RustUnpairedDeviceAuthThrottleState

  constructor(options: UnpairedDeviceAuthThrottleOptions) {
    this.onTrigger = options.onTrigger
    this.now = options.now ?? Date.now
    this.state = {
      failureThreshold: options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD,
      windowMs: options.windowMs ?? DEFAULT_WINDOW_MS,
      failureTimestamps: [],
      triggered: false
    }
  }

  recordFailure(): void {
    if (this.state.triggered) {
      return
    }
    const res = recordUnpairedDeviceAuthFailureViaRust(this.state, this.now())
    this.state = res.state
    if (res.fired) {
      this.onTrigger()
    }
  }
}
