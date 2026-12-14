import { RustMultiplexServiceWorker } from '../rust-runtime/rust-multiplex-client'
import type {
  RustDispatchPreflightDecision,
  RustDispatchPreflightInput,
  RustRecoverableRunInput,
  RustRetainedRunRecoveryPlan,
  RustRetainedRunSweepDecision,
  RustRetainedRunSweepInput,
  RustReusableRunSelection,
  RustRunTerminalRetentionPlan,
  RustRunTerminalRetentionPlanInput,
  RustSelectReusableRunInput,
  RustWakeGateEvalDecision,
  RustWakeGateEvalInput
} from './rust-automation-execution-protocol'

export * from './rust-automation-execution-protocol'

type AutomationExecutionRequest =
  | { op: 'plan_retained_run_recovery'; runs: RustRecoverableRunInput[] }
  | ({ op: 'evaluate_retained_run_sweep' } & RustRetainedRunSweepInput)
  | ({ op: 'evaluate_automation_wake_gate' } & RustWakeGateEvalInput)
  | ({ op: 'evaluate_dispatch_preflight' } & RustDispatchPreflightInput)
  | ({ op: 'plan_run_terminal_retention' } & RustRunTerminalRetentionPlanInput)
  | ({ op: 'select_reusable_automation_run' } & RustSelectReusableRunInput)

type AutomationExecutionResponse = {
  ok?: boolean
  error?: string
  plan?: RustRetainedRunRecoveryPlan | RustRunTerminalRetentionPlan
  decision?: RustRetainedRunSweepDecision | RustWakeGateEvalDecision | RustDispatchPreflightDecision
  selection?: RustReusableRunSelection
}

let sharedWorker: RustMultiplexServiceWorker<
  AutomationExecutionRequest,
  AutomationExecutionResponse
> | null = null

function getAutomationExecutionWorker(): RustMultiplexServiceWorker<
  AutomationExecutionRequest,
  AutomationExecutionResponse
> {
  if (!sharedWorker) {
    sharedWorker = new RustMultiplexServiceWorker<
      AutomationExecutionRequest,
      AutomationExecutionResponse
    >({
      service: 'tools-policy-ops'
    })
  }
  return sharedWorker
}

export function createRustAutomationExecutionClient(executable?: string) {
  const worker = executable
    ? new RustMultiplexServiceWorker<AutomationExecutionRequest, AutomationExecutionResponse>({
        service: 'tools-policy-ops',
        executable
      })
    : getAutomationExecutionWorker()

  return {
    async planRetainedRunRecovery(
      runs: RustRecoverableRunInput[],
      signal?: AbortSignal
    ): Promise<RustRetainedRunRecoveryPlan> {
      const res = await worker.request({ op: 'plan_retained_run_recovery', runs }, signal)
      if (!res.plan || !('strandImmediately' in res.plan)) {
        throw new Error('tavro-rust tools-policy-ops returned empty retained run recovery plan')
      }
      return res.plan
    },

    async evaluateRetainedRunSweep(
      input: RustRetainedRunSweepInput,
      signal?: AbortSignal
    ): Promise<RustRetainedRunSweepDecision> {
      const res = await worker.request({ op: 'evaluate_retained_run_sweep', ...input }, signal)
      if (!res.decision || !('keepArmed' in res.decision)) {
        throw new Error('tavro-rust tools-policy-ops returned empty retained run sweep decision')
      }
      return res.decision
    },

    async evaluateWakeGate(
      input: RustWakeGateEvalInput,
      signal?: AbortSignal
    ): Promise<RustWakeGateEvalDecision> {
      const res = await worker.request({ op: 'evaluate_automation_wake_gate', ...input }, signal)
      if (!res.decision || !('admitted' in res.decision)) {
        throw new Error('tavro-rust tools-policy-ops returned empty wake gate decision')
      }
      return res.decision
    },

    async evaluateDispatchPreflight(
      input: RustDispatchPreflightInput,
      signal?: AbortSignal
    ): Promise<RustDispatchPreflightDecision> {
      const res = await worker.request({ op: 'evaluate_dispatch_preflight', ...input }, signal)
      if (!res.decision || !('outcome' in res.decision)) {
        throw new Error('tavro-rust tools-policy-ops returned empty dispatch preflight decision')
      }
      return res.decision
    },

    async planRunTerminalRetention(
      input: RustRunTerminalRetentionPlanInput,
      signal?: AbortSignal
    ): Promise<RustRunTerminalRetentionPlan> {
      const res = await worker.request({ op: 'plan_run_terminal_retention', ...input }, signal)
      if (!res.plan || !('recordFirstSeen' in res.plan)) {
        throw new Error('tavro-rust tools-policy-ops returned empty terminal retention plan')
      }
      return res.plan
    },

    async selectReusableAutomationRun(
      input: RustSelectReusableRunInput,
      signal?: AbortSignal
    ): Promise<RustReusableRunSelection> {
      const res = await worker.request({ op: 'select_reusable_automation_run', ...input }, signal)
      if (!res.selection || !Array.isArray(res.selection.candidateRunIds)) {
        throw new Error('tavro-rust tools-policy-ops returned empty reusable run selection')
      }
      return res.selection
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}

export function planRetainedRunRecoveryViaRust(
  runs: RustRecoverableRunInput[],
  signal?: AbortSignal
): Promise<RustRetainedRunRecoveryPlan> {
  return createRustAutomationExecutionClient().planRetainedRunRecovery(runs, signal)
}

export function evaluateRetainedRunSweepViaRust(
  input: RustRetainedRunSweepInput,
  signal?: AbortSignal
): Promise<RustRetainedRunSweepDecision> {
  return createRustAutomationExecutionClient().evaluateRetainedRunSweep(input, signal)
}

export function evaluateAutomationWakeGateViaRust(
  input: RustWakeGateEvalInput,
  signal?: AbortSignal
): Promise<RustWakeGateEvalDecision> {
  return createRustAutomationExecutionClient().evaluateWakeGate(input, signal)
}

export function evaluateDispatchPreflightViaRust(
  input: RustDispatchPreflightInput,
  signal?: AbortSignal
): Promise<RustDispatchPreflightDecision> {
  return createRustAutomationExecutionClient().evaluateDispatchPreflight(input, signal)
}

export function planRunTerminalRetentionViaRust(
  input: RustRunTerminalRetentionPlanInput,
  signal?: AbortSignal
): Promise<RustRunTerminalRetentionPlan> {
  return createRustAutomationExecutionClient().planRunTerminalRetention(input, signal)
}

export function selectReusableAutomationRunViaRust(
  input: RustSelectReusableRunInput,
  signal?: AbortSignal
): Promise<RustReusableRunSelection> {
  return createRustAutomationExecutionClient().selectReusableAutomationRun(input, signal)
}
