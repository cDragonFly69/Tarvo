// Resolves and validates the optional CC Switch provider/account route of a local worker start.
import type { CcSwitchRoute } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { AgentLaunchModeReceipt } from '../../../../../../../shared/agent-launch/contracts/agent-launch-intent'
import { resolveWorkerStartCcSwitchRoute } from '../../../../../../../shared/orchestration/worker-start-cc-switch-route'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import type { TuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent'
import type { WorkerStartInput } from './worker-start-input'

export function resolveLocalWorkerStartRoute(
  params: WorkerStartInput,
  agent: TuiAgent | undefined,
  launchPreferences?: { model?: string; effort?: string }
): CcSwitchRoute | undefined {
  let route: CcSwitchRoute | undefined
  try {
    route = resolveWorkerStartCcSwitchRoute({
      agent,
      model: launchPreferences?.model ?? params.model,
      effort: launchPreferences?.effort ?? params.effort,
      providerId: params.providerId,
      accountId: params.accountId
    })
  } catch (error) {
    throw new OrchestrationError(
      'invalid_argument',
      error instanceof Error ? error.message : String(error),
      { effectsApplied: false }
    )
  }
  if (route && params.terminal) {
    throw new OrchestrationError(
      'invalid_argument',
      '--provider-id cannot be applied when reusing an existing terminal.',
      { effectsApplied: false }
    )
  }
  return route
}

export function assertLocalWorkerRouteMode(
  route: CcSwitchRoute | undefined,
  mode: AgentLaunchModeReceipt,
  effectsApplied = false,
  params?: Pick<WorkerStartInput, 'reuseRoute'>
): AgentLaunchModeReceipt {
  if (params?.reuseRoute && mode.mode !== 'structured') {
    throw new OrchestrationError(
      'invalid_argument',
      'Reusing a worker route requires a structured chat.'
    )
  }
  if (route && mode.mode !== 'structured') {
    throw new OrchestrationError(
      'capability_unsupported',
      `The selected provider/account needs a structured chat worker; this start would use a terminal agent.${effectsApplied ? '' : ' No effects were applied.'}`,
      { effectsApplied }
    )
  }
  return mode
}
