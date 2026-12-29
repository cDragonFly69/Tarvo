import { invokeRemoteSubcommandSync } from './rust-remote-ssh-bridge'
import type { MultiplexerWriterLane } from '../protocol/ssh-multiplexer-transport-writer'

export type RustSshReconnectLadderState = {
  delayIndex: number
  consecutiveFailedAttempts: number
  connectedAtMs: number | null
}

export type RustSshReconnectDecision =
  | { kind: 'retry'; delayMs: number; attemptIndex: number }
  | { kind: 'give-up' }

export type RustSshErrorInput = {
  message: string
  code?: string
  level?: string
  isHostKeyVerificationError?: boolean
  targetGssapiAuthentication?: boolean
  resolvedGssapiAuthentication?: boolean
}

export type RustSshErrorClassification = {
  isPassphraseError: boolean
  isAuthError: boolean
  isAgentFallbackError: boolean
  isTransientError: boolean
  isSystemSshFallbackError: boolean
  isSsh2AlgorithmNegotiationError: boolean
  isGssapiSystemSshFallbackCandidate: boolean
  isTransientReconnectError: boolean
  isDefiniteSystemSshHostFailure: boolean
}

export type RustSleepHoldPhase = 'awake' | 'sleeping' | 'wake-suppression'

export type RustSshHostSleepHoldState = {
  phase: RustSleepHoldPhase
  sleepingSinceMs: number | null
  wokeAtMs: number | null
  suppressionUntilMs: number | null
}

export type RustSshHostSleepHoldEvaluation = {
  held: boolean
  heldByVmAsleep: boolean
  heldByHostSleep: boolean
  isRuntimeOwned: boolean
  remainingSuppressionMs: number
  state: RustSshHostSleepHoldState
}

export type RustMuxQueueItem = {
  id: number
  bytes: number
}

export type RustMuxLaneLimits = {
  ordinaryMaxBytes?: number
  ordinaryMaxFrames?: number
  controlMaxBytes?: number
  controlMaxFrames?: number
  controlWritesBeforeOrdinary?: number
}

export type RustMuxSchedulerState = {
  ordinary: RustMuxQueueItem[]
  control: RustMuxQueueItem[]
  liveness: RustMuxQueueItem[]
  controlWritesSinceOrdinary: number
}

export type RustMuxAdmissionResult = {
  admitted: boolean
  reason?: string
}

export function createInitialLadderState(): RustSshReconnectLadderState {
  return { delayIndex: 0, consecutiveFailedAttempts: 0, connectedAtMs: null }
}

export function createInitialSleepHoldState(): RustSshHostSleepHoldState {
  return {
    phase: 'awake',
    sleepingSinceMs: null,
    wokeAtMs: null,
    suppressionUntilMs: null
  }
}

export function createInitialMuxSchedulerState(): RustMuxSchedulerState {
  return {
    ordinary: [],
    control: [],
    liveness: [],
    controlWritesSinceOrdinary: 0
  }
}

export function ladderNextViaRust(
  state: RustSshReconnectLadderState,
  nowMs: number
): { state: RustSshReconnectLadderState; decision: RustSshReconnectDecision } {
  return invokeRemoteSubcommandSync<{
    state: RustSshReconnectLadderState
    decision: RustSshReconnectDecision
  }>('remote-ssh-scheduler', { op: 'ladder_next', state, nowMs })
}

export function ladderMarkConnectedViaRust(
  state: RustSshReconnectLadderState,
  nowMs: number
): RustSshReconnectLadderState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshReconnectLadderState }>(
    'remote-ssh-scheduler',
    { op: 'ladder_mark_connected', state, nowMs }
  )
  return response.state
}

export function ladderMarkAttemptFailedViaRust(
  state: RustSshReconnectLadderState
): RustSshReconnectLadderState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshReconnectLadderState }>(
    'remote-ssh-scheduler',
    { op: 'ladder_mark_attempt_failed', state }
  )
  return response.state
}

export function ladderResetViaRust(): RustSshReconnectLadderState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshReconnectLadderState }>(
    'remote-ssh-scheduler',
    { op: 'ladder_reset' }
  )
  return response.state
}

export function classifySshErrorViaRust(input: RustSshErrorInput): RustSshErrorClassification {
  const response = invokeRemoteSubcommandSync<{ classification: RustSshErrorClassification }>(
    'remote-ssh-scheduler',
    { op: 'classify_error', input }
  )
  return response.classification
}

export function evaluateSshHostSleepHoldViaRust(
  targetId: string,
  vmAsleep?: boolean,
  state?: RustSshHostSleepHoldState,
  nowMs?: number
): RustSshHostSleepHoldEvaluation {
  return invokeRemoteSubcommandSync<RustSshHostSleepHoldEvaluation>('remote-ssh-scheduler', {
    op: 'sleep_hold_evaluate',
    targetId,
    vmAsleep,
    state,
    nowMs
  })
}

export function transitionSshHostSleepViaRust(
  state: RustSshHostSleepHoldState,
  nowMs: number
): RustSshHostSleepHoldState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshHostSleepHoldState }>(
    'remote-ssh-scheduler',
    { op: 'sleep_hold_sleep', state, nowMs }
  )
  return response.state
}

export function transitionSshHostWakeViaRust(
  state: RustSshHostSleepHoldState,
  nowMs: number,
  suppressionWindowMs?: number
): RustSshHostSleepHoldState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshHostSleepHoldState }>(
    'remote-ssh-scheduler',
    { op: 'sleep_hold_wake', state, nowMs, suppressionWindowMs }
  )
  return response.state
}

export function formatSshHostAsleepErrorViaRust(label: string): { code: string; message: string } {
  return invokeRemoteSubcommandSync<{ code: string; message: string }>('remote-ssh-scheduler', {
    op: 'sleep_hold_format_error',
    label
  })
}

export function shouldRetryAfterNetworkReturnViaRust(params: {
  status: string
  hasReconnectTimer: boolean
  backgroundAttemptStartedAtMs: number | null
  nowMs: number
  mayRedial: boolean
  awaitingCredential: boolean
}): boolean {
  const response = invokeRemoteSubcommandSync<{ shouldRetry: boolean }>('remote-ssh-scheduler', {
    op: 'retry_after_network_return',
    ...params
  })
  return response.shouldRetry
}

export function checkMuxAdmissionViaRust(params: {
  lane: MultiplexerWriterLane
  bytes: number
  retainedOrdinaryBytes: number
  retainedOrdinaryFrames: number
  retainedControlBytes: number
  retainedControlFrames: number
  limits?: RustMuxLaneLimits
}): RustMuxAdmissionResult {
  return invokeRemoteSubcommandSync<RustMuxAdmissionResult>('remote-ssh-scheduler', {
    op: 'mux_check_admission',
    ...params
  })
}

export function muxEnqueueViaRust(
  state: RustMuxSchedulerState,
  id: number,
  lane: MultiplexerWriterLane,
  bytes = 0,
  limits?: RustMuxLaneLimits
): { admitted: boolean; reason?: string; state: RustMuxSchedulerState } {
  return invokeRemoteSubcommandSync<{
    admitted: boolean
    reason?: string
    state: RustMuxSchedulerState
  }>('remote-ssh-scheduler', { op: 'mux_enqueue', state, id, lane, bytes, limits })
}

export function muxSelectViaRust(
  state: RustMuxSchedulerState,
  limits?: RustMuxLaneLimits
): {
  selectedId: number | null
  lane?: MultiplexerWriterLane
  state: RustMuxSchedulerState
} {
  return invokeRemoteSubcommandSync<{
    selectedId: number | null
    lane?: MultiplexerWriterLane
    state: RustMuxSchedulerState
  }>('remote-ssh-scheduler', { op: 'mux_select', state, limits })
}

export function muxClearViaRust(state: RustMuxSchedulerState): {
  clearedIds: number[]
  state: RustMuxSchedulerState
} {
  return invokeRemoteSubcommandSync<{
    clearedIds: number[]
    state: RustMuxSchedulerState
  }>('remote-ssh-scheduler', { op: 'mux_clear', state })
}
