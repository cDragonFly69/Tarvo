import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import { getShieldVmSetupProgressViaApi } from './shield-panel-api-dispatch'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { AnyWindowShieldApi } from './shield-panel-backend-adapter'

export type ShieldApiSource = AnyWindowShieldApi

/** Polls main for setup progress; one IPC in flight at a time, never throws. */
export function startVmSetupProgressPolling(
  shieldApi: ShieldApiSource,
  onProgress: (progress: ShieldVmSetupProgress) => void,
  intervalMs = 350
): { clear: () => void } {
  let inFlight = false
  const poll = (): void => {
    if (inFlight) {
      return
    }
    inFlight = true
    void getShieldVmSetupProgressViaApi(shieldApi)
      .then((progress) => {
        if (progress) {
          onProgress(progress)
        }
      })
      .catch(() => {})
      .finally(() => {
        inFlight = false
      })
  }
  return {
    // An immediate first read could return the previous run's final frame and stop this one.
    clear: installWindowVisibilityInterval({
      run: poll,
      runOnInstall: false,
      intervalMs,
      pauseWhenUnfocused: false
    })
  }
}
