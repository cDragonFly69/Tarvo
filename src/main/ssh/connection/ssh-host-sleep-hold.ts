import {
  createInitialSleepHoldState,
  evaluateSshHostSleepHoldViaRust,
  formatSshHostAsleepErrorViaRust,
  transitionSshHostSleepViaRust,
  transitionSshHostWakeViaRust,
  type RustSshHostSleepHoldEvaluation,
  type RustSshHostSleepHoldState
} from '../config/rust-remote-ssh-scheduler-bridge'

/** Whether an Tavro-owned SSH host serves a workspace VM that is asleep. Desktop main registers
 *  it; the SSH layer only reads it, so it stays free of the VM store. */
let asleepCheck: ((targetId: string) => boolean) | null = null
let hostSleepHoldState: RustSshHostSleepHoldState = createInitialSleepHoldState()

export function setSshHostAsleepCheck(check: ((targetId: string) => boolean) | null): void {
  asleepCheck = check
}

export function recordSshHostSleep(nowMs = Date.now(), executable?: string): void {
  hostSleepHoldState = transitionSshHostSleepViaRust(hostSleepHoldState, nowMs, executable)
}

export function recordSshHostWake(
  nowMs = Date.now(),
  suppressionWindowMs?: number,
  executable?: string
): void {
  hostSleepHoldState = transitionSshHostWakeViaRust(
    hostSleepHoldState,
    nowMs,
    suppressionWindowMs,
    executable
  )
}

export function resetSshHostSleepHoldState(): void {
  hostSleepHoldState = createInitialSleepHoldState()
}

export function evaluateSshHostSleepHold(
  targetId: string,
  nowMs = Date.now(),
  executable?: string
): RustSshHostSleepHoldEvaluation {
  let vmAsleep = false
  if (asleepCheck) {
    try {
      vmAsleep = asleepCheck(targetId)
    } catch {
      // An unreadable VM record must not strand a host that may be up.
      vmAsleep = false
    }
  }
  const evaluation = evaluateSshHostSleepHoldViaRust(
    targetId,
    vmAsleep,
    hostSleepHoldState,
    nowMs,
    executable
  )
  hostSleepHoldState = evaluation.state
  return evaluation
}

/** An asleep VM's SSH host takes no background login: some providers resume a paused VM on any
 *  SSH login, which would undo the sleep (#36363). Only a wake of the workspace lifts it. */
export function isSshHostHeldAsleep(targetId: string): boolean {
  return evaluateSshHostSleepHold(targetId).held
}

export const SSH_HOST_ASLEEP_ERROR_CODE = 'ssh_host_asleep'

/** Not an auth or transient failure: callers neither ask for a sign-in nor retry it. */
export function createSshHostAsleepError(label: string, executable?: string): Error {
  const payload = formatSshHostAsleepErrorViaRust(label, executable)
  return Object.assign(new Error(payload.message), { code: payload.code })
}
