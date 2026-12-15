import { RustMultiplexServiceWorker } from '../rust-runtime/rust-multiplex-client'
import type {
  RustBotWorkHoursEvaluation,
  RustBotWorkHoursInput,
  RustDueRunWindowDecision,
  RustDueRunWindowInput,
  RustEventTriggerEvalInput,
  RustEventTriggerEvaluation,
  RustOccurrenceInput
} from './rust-automation-rules-protocol'

export * from './rust-automation-rules-protocol'

type AutomationRulesRequest =
  | ({ op: 'evaluate_automation_due_window' } & RustDueRunWindowInput)
  | ({ op: 'evaluate_bot_work_hours' } & RustBotWorkHoursInput)
  | ({ op: 'evaluate_automation_event_trigger' } & RustEventTriggerEvalInput)
  | ({ op: 'compute_next_automation_occurrence'; after: number } & RustOccurrenceInput)
  | ({ op: 'compute_latest_automation_occurrence'; now: number } & RustOccurrenceInput)

type AutomationRulesResponse = {
  ok?: boolean
  error?: string
  decision?: RustDueRunWindowDecision
  evaluation?: RustBotWorkHoursEvaluation | RustEventTriggerEvaluation
  occurrence?: number | null
}

let sharedWorker: RustMultiplexServiceWorker<
  AutomationRulesRequest,
  AutomationRulesResponse
> | null = null

function getAutomationRulesWorker(): RustMultiplexServiceWorker<
  AutomationRulesRequest,
  AutomationRulesResponse
> {
  if (!sharedWorker) {
    sharedWorker = new RustMultiplexServiceWorker<AutomationRulesRequest, AutomationRulesResponse>({
      service: 'tools-policy-ops'
    })
  }
  return sharedWorker
}

export function createRustAutomationRulesClient(executable?: string) {
  const worker = executable
    ? new RustMultiplexServiceWorker<AutomationRulesRequest, AutomationRulesResponse>({
        service: 'tools-policy-ops',
        executable
      })
    : getAutomationRulesWorker()

  return {
    async evaluateDueWindow(
      input: RustDueRunWindowInput,
      signal?: AbortSignal
    ): Promise<RustDueRunWindowDecision> {
      const res = await worker.request({ op: 'evaluate_automation_due_window', ...input }, signal)
      if (!res.decision) {
        throw new Error('tavro-rust tools-policy-ops returned empty automation due decision')
      }
      return res.decision
    },

    async evaluateBotWorkHours(
      input: RustBotWorkHoursInput,
      signal?: AbortSignal
    ): Promise<RustBotWorkHoursEvaluation> {
      const res = await worker.request({ op: 'evaluate_bot_work_hours', ...input }, signal)
      if (!res.evaluation || !('workingNow' in res.evaluation)) {
        throw new Error('tavro-rust tools-policy-ops returned empty bot work hours evaluation')
      }
      return res.evaluation
    },

    async evaluateEventTrigger(
      input: RustEventTriggerEvalInput,
      signal?: AbortSignal
    ): Promise<RustEventTriggerEvaluation> {
      const res = await worker.request(
        { op: 'evaluate_automation_event_trigger', ...input },
        signal
      )
      if (!res.evaluation || !('decision' in res.evaluation)) {
        throw new Error('tavro-rust tools-policy-ops returned empty event trigger evaluation')
      }
      return res.evaluation
    },

    async computeNextOccurrence(
      input: RustOccurrenceInput & { after: number },
      signal?: AbortSignal
    ): Promise<number> {
      const res = await worker.request(
        { op: 'compute_next_automation_occurrence', ...input },
        signal
      )
      if (typeof res.occurrence !== 'number') {
        throw new Error('tavro-rust tools-policy-ops returned empty next automation occurrence')
      }
      return res.occurrence
    },

    async computeLatestOccurrence(
      input: RustOccurrenceInput & { now: number },
      signal?: AbortSignal
    ): Promise<number | null> {
      const res = await worker.request(
        { op: 'compute_latest_automation_occurrence', ...input },
        signal
      )
      return typeof res.occurrence === 'number' ? res.occurrence : null
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}

export function evaluateAutomationDueWindowViaRust(
  input: RustDueRunWindowInput,
  signal?: AbortSignal
): Promise<RustDueRunWindowDecision> {
  return createRustAutomationRulesClient().evaluateDueWindow(input, signal)
}

export function evaluateBotWorkHoursViaRust(
  input: RustBotWorkHoursInput,
  signal?: AbortSignal
): Promise<RustBotWorkHoursEvaluation> {
  return createRustAutomationRulesClient().evaluateBotWorkHours(input, signal)
}

export function evaluateAutomationEventTriggerViaRust(
  input: RustEventTriggerEvalInput,
  signal?: AbortSignal
): Promise<RustEventTriggerEvaluation> {
  return createRustAutomationRulesClient().evaluateEventTrigger(input, signal)
}

export function computeNextAutomationOccurrenceViaRust(
  input: RustOccurrenceInput & { after: number },
  signal?: AbortSignal
): Promise<number> {
  return createRustAutomationRulesClient().computeNextOccurrence(input, signal)
}

export function computeLatestAutomationOccurrenceViaRust(
  input: RustOccurrenceInput & { now: number },
  signal?: AbortSignal
): Promise<number | null> {
  return createRustAutomationRulesClient().computeLatestOccurrence(input, signal)
}
