import type { AutomationRun } from '../../shared/automations/history/automation-run'
import type { AutomationRunFailure } from '../../shared/automations/history/automation-run-failure-copy'

export type RustRecoverableRunInput = {
  id: string
  status: string
  trigger: string
  errorCode?: string | null
  hasTerminalHandle: boolean
}

export type RustStrandedRunDecision = {
  runId: string
  error: string
}

export type RustRetainedRunRecoveryPlan = {
  strandImmediately: RustStrandedRunDecision[]
  attachImmediately: string[]
  trackPendingReattach: string[]
  keepDeferredPending: string[]
}

export type RustPendingRetainedRunInput = {
  id: string
  status: string
  stillRetained: boolean
  attached: boolean
}

export type RustRetainedRunSweepInput = {
  pendingRuns: RustPendingRetainedRunInput[]
  surfaceReadyAt?: number | null
  now: number
  surfaceSettleMs?: number
}

export type RustRetainedRunSweepAction =
  | { action: 'drop_settled'; runId: string }
  | { action: 'drop_attached'; runId: string }
  | { action: 'strand'; runId: string; error: string }
  | { action: 'keep_waiting'; runId: string }

export type RustRetainedRunSweepDecision = {
  actions: RustRetainedRunSweepAction[]
  remainingRunIds: string[]
  keepArmed: boolean
  strandAt: number | null
}

export type RustWakeGateEvalInput = {
  hasEnabledAutomations: boolean
  systemSettled: boolean
  heldSince?: number | null
  now: number
  tickMs: number
  wakeSettleMs: number
}

export type RustWakeGateEvalDecision = {
  admitted: boolean
  nextHeldSince: number | null
  creditedDelayMs: number
}

export type RustAutomationFailurePayload = {
  error: string
  errorCode?: string
  errorParams?: Record<string, string>
}

export type RustDispatchPreflightInput = {
  isActive: boolean
  runExists: boolean
  automationExists: boolean
  isTavrodFenced?: boolean
  runStatus: string
  expectedStatus: string
  definitionChanged?: boolean
  destinationChanged?: boolean
  targetOk: boolean
  targetKind?: 'bot' | 'repo' | null
  targetFailure?: RustAutomationFailurePayload | null
  wslMoveBackoff?: 'moving' | 'owned_by_host' | null
  wslDistroStopped?: string | null
  surface?: string | null
  hasRepoLauncher?: boolean
  hasBotLauncher?: boolean
  hasChatLauncher?: boolean
  agentSupported?: boolean
}

export type RustDispatchPreflightDecision = {
  outcome: 'proceed' | 'already_settled' | 'cancel' | 'refuse' | 'fail_unsupported_agent'
  launcherKind?: 'bot' | 'chat' | 'terminal'
  cancelReason?: string
  failure?: RustAutomationFailurePayload
}

export type RustRetentionRunInput = {
  id: string
  automationId: string
  status: string
  dispatchedAt?: number | null
  startedAt?: number | null
  createdAt: number
  terminalPaneKey?: string | null
  terminalPtyId?: string | null
  firstSeenAt?: number | null
  terminalAlive: boolean
  paneKept?: boolean
  clientUse: 'used' | 'unused' | 'unknown'
  ownsWorkspace?: boolean
}

export type RustRunTerminalRetentionPlanInput = {
  automationId: string
  runs: RustRetentionRunInput[]
  now: number
  keep?: number
  graceMs?: number
}

export type RustRetentionAction =
  | { action: 'forget_dead'; runId: string; keepPane: boolean }
  | { action: 'skip_reused_pane'; runId: string }
  | { action: 'keep_within_quota'; runId: string }
  | { action: 'wait_grace'; runId: string }
  | { action: 'skip_in_use'; runId: string }
  | { action: 'sleep_workspace'; runId: string }
  | { action: 'close_and_forget'; runId: string }
  | { action: 'probe_shell_then_close'; runId: string }

export type RustRunTerminalRetentionPlan = {
  actions: RustRetentionAction[]
  recordFirstSeen: { runId: string; seenAt: number }[]
}

export type RustReusableRunTargetInput = {
  hostId: string
  repoId: string
  path: string
}

export type RustReusableCandidateRunInput = {
  id: string
  automationId: string
  status: string
  workspaceId?: string | null
  dispatchedAt?: number | null
  startedAt?: number | null
  createdAt: number
  terminalPaneKey?: string | null
  terminalPtyId?: string | null
  runContext?: RustReusableRunTargetInput | null
  paneAgentState?: string | null
  paneAgentType?: string | null
}

export type RustSelectReusableRunInput = {
  automationId: string
  agentId: string
  worktreeId: string
  target: RustReusableRunTargetInput
  currentRunId: string
  runs: RustReusableCandidateRunInput[]
}

export type RustReusableRunSelection = {
  candidateRunIds: string[]
}

export function toRustFailurePayload(
  failure: AutomationRunFailure | null | undefined
): RustAutomationFailurePayload | undefined {
  if (!failure) {
    return undefined
  }
  const errorParams = failure.errorParams
    ? Object.fromEntries(
        Object.entries(failure.errorParams).map(([key, value]) => [key, String(value)])
      )
    : undefined
  return {
    error: failure.error,
    ...(failure.errorCode ? { errorCode: failure.errorCode } : {}),
    ...(errorParams ? { errorParams } : {})
  }
}

export function fromRustFailurePayload(
  payload: RustAutomationFailurePayload
): AutomationRunFailure {
  return {
    error: payload.error,
    ...(payload.errorCode ? { errorCode: payload.errorCode } : {}),
    ...(payload.errorParams ? { errorParams: payload.errorParams } : {})
  }
}

export function toRustRecoverableRunInputs(
  runs: readonly AutomationRun[],
  hasTerminalHandle: (run: AutomationRun) => boolean
): RustRecoverableRunInput[] {
  return runs.map((run) => ({
    id: run.id,
    status: run.status,
    trigger: run.trigger,
    errorCode: run.errorCode ?? null,
    hasTerminalHandle: hasTerminalHandle(run)
  }))
}
