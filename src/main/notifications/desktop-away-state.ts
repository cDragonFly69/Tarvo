import { DESKTOP_AWAY_SECONDS } from '../../shared/app-lifecycle/presence/desktop-away-threshold'
import {
  NotificationPolicyRustUnavailableError,
  rustComputeDesktopAway
} from './rust-notification-policy-client'

type IdleMonitor = {
  getSystemIdleState(threshold: number): string
  getSystemIdleTime(): number
}

export function readDesktopAwayState(monitor: IdleMonitor): boolean | undefined {
  let state: string
  let idle: number
  try {
    state = monitor.getSystemIdleState(DESKTOP_AWAY_SECONDS)
    idle = monitor.getSystemIdleTime()
  } catch {
    // Unknown presence must not silence a phone.
    return undefined
  }
  try {
    return rustComputeDesktopAway(state, idle, DESKTOP_AWAY_SECONDS)
  } catch (error) {
    if (error instanceof NotificationPolicyRustUnavailableError) {
      throw error
    }
    return undefined
  }
}
