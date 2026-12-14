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
  nowMs: number,
  executable?: string
): { state: RustSshReconnectLadderState; decision: RustSshReconnectDecision } {
  return invokeRemoteSubcommandSync<{
    state: RustSshReconnectLadderState
    decision: RustSshReconnectDecision
  }>('remote-ssh-scheduler', { op: 'ladder_next', state, nowMs }, executable)
}

export function ladderMarkConnectedViaRust(
  state: RustSshReconnectLadderState,
  nowMs: number,
  executable?: string
): RustSshReconnectLadderState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshReconnectLadderState }>(
    'remote-ssh-scheduler',
    { op: 'ladder_mark_connected', state, nowMs },
    executable
  )
  return response.state
}

export function ladderMarkAttemptFailedViaRust(
  state: RustSshReconnectLadderState,
  executable?: string
): RustSshReconnectLadderState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshReconnectLadderState }>(
    'remote-ssh-scheduler',
    { op: 'ladder_mark_attempt_failed', state },
    executable
  )
  return response.state
}

export function ladderResetViaRust(executable?: string): RustSshReconnectLadderState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshReconnectLadderState }>(
    'remote-ssh-scheduler',
    { op: 'ladder_reset' },
    executable
  )
  return response.state
}

export function classifySshErrorViaRust(
  input: RustSshErrorInput,
  executable?: string
): RustSshErrorClassification {
  const response = invokeRemoteSubcommandSync<{ classification: RustSshErrorClassification }>(
    'remote-ssh-scheduler',
    { op: 'classify_error', input },
    executable
  )
  return response.classification
}

export function evaluateSshHostSleepHoldViaRust(
  targetId: string,
  vmAsleep?: boolean,
  state?: RustSshHostSleepHoldState,
  nowMs?: number,
  executable?: string
): RustSshHostSleepHoldEvaluation {
  return invokeRemoteSubcommandSync<RustSshHostSleepHoldEvaluation>(
    'remote-ssh-scheduler',
    { op: 'sleep_hold_evaluate', targetId, vmAsleep, state, nowMs },
    executable
  )
}

export function transitionSshHostSleepViaRust(
  state: RustSshHostSleepHoldState,
  nowMs: number,
  executable?: string
): RustSshHostSleepHoldState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshHostSleepHoldState }>(
    'remote-ssh-scheduler',
    { op: 'sleep_hold_sleep', state, nowMs },
    executable
  )
  return response.state
}

export function transitionSshHostWakeViaRust(
  state: RustSshHostSleepHoldState,
  nowMs: number,
  suppressionWindowMs?: number,
  executable?: string
): RustSshHostSleepHoldState {
  const response = invokeRemoteSubcommandSync<{ state: RustSshHostSleepHoldState }>(
    'remote-ssh-scheduler',
    { op: 'sleep_hold_wake', state, nowMs, suppressionWindowMs },
    executable
  )
  return response.state
}

export function formatSshHostAsleepErrorViaRust(
  label: string,
  executable?: string
): { code: string; message: string } {
  return invokeRemoteSubcommandSync<{ code: string; message: string }>(
    'remote-ssh-scheduler',
    { op: 'sleep_hold_format_error', label },
    executable
  )
}

export function shouldRetryAfterNetworkReturnViaRust(
  params: {
    status: string
    hasReconnectTimer: boolean
    backgroundAttemptStartedAtMs: number | null
    nowMs: number
    mayRedial: boolean
    awaitingCredential: boolean
  },
  executable?: string
): boolean {
  const response = invokeRemoteSubcommandSync<{ shouldRetry: boolean }>(
    'remote-ssh-scheduler',
    { op: 'retry_after_network_return', ...params },
    executable
  )
  return response.shouldRetry
}

export function checkMuxAdmissionViaRust(
  params: {
    lane: MultiplexerWriterLane
    bytes: number
    retainedOrdinaryBytes: number
    retainedOrdinaryFrames: number
    retainedControlBytes: number
    retainedControlFrames: number
    limits?: RustMuxLaneLimits
  },
  executable?: string
): RustMuxAdmissionResult {
  return invokeRemoteSubcommandSync<RustMuxAdmissionResult>(
    'remote-ssh-scheduler',
    { op: 'mux_check_admission', ...params },
    executable
  )
}

export function muxEnqueueViaRust(
  state: RustMuxSchedulerState,
  id: number,
  lane: MultiplexerWriterLane,
  bytes = 0,
  limits?: RustMuxLaneLimits,
  executable?: string
): { admitted: boolean; reason?: string; state: RustMuxSchedulerState } {
  return invokeRemoteSubcommandSync<{
    admitted: boolean
    reason?: string
    state: RustMuxSchedulerState
  }>('remote-ssh-scheduler', { op: 'mux_enqueue', state, id, lane, bytes, limits }, executable)
}

export function muxSelectViaRust(
  state: RustMuxSchedulerState,
  limits?: RustMuxLaneLimits,
  executable?: string
): {
  selectedId: number | null
  lane?: MultiplexerWriterLane
  state: RustMuxSchedulerState
} {
  return invokeRemoteSubcommandSync<{
    selectedId: number | null
    lane?: MultiplexerWriterLane
    state: RustMuxSchedulerState
  }>('remote-ssh-scheduler', { op: 'mux_select', state, limits }, executable)
}

export function muxClearViaRust(
  state: RustMuxSchedulerState,
  executable?: string
): { clearedIds: number[]; state: RustMuxSchedulerState } {
  return invokeRemoteSubcommandSync<{
    clearedIds: number[]
    state: RustMuxSchedulerState
  }>('remote-ssh-scheduler', { op: 'mux_clear', state }, executable)
}
