import type { AgentSessionCapabilities } from '../../../shared/agent-session/capabilities/agent-session-capabilities'
import { agentSessionCanCompact } from '../../../shared/agent-session/capabilities/agent-session-capabilities'
import { agentSessionFailureFact } from '../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../shared/agent-session/failures/agent-session-failure-words'
import type {
  AgentSessionCommandAdmission,
  StructuredAgentSessionCommandRun
} from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import type { AcpStructuredOptions } from '../options/acp-structured-options'
import type { AcpStructuredTurnsDeps } from './acp-turn-dispatch-contract'

export type AcpCompactionPolicy = {
  spec: Pick<AcpLaunchSpec, 'compaction' | 'compactionInstructions' | 'dialect'>
  options: Pick<AcpStructuredOptions, 'readCommands'>
}

export function acpCompactionCapabilities(
  spec: Pick<AcpLaunchSpec, 'compaction' | 'compactionInstructions'>
): Pick<AgentSessionCapabilities, 'compact' | 'compactIfAdvertised' | 'compactInstructions'> {
  return {
    compact: spec.compaction === true,
    ...(spec.compaction === 'advertised' ? { compactIfAdvertised: true as const } : {}),
    compactInstructions: spec.compactionInstructions === true
  }
}

export async function admitAcpCompaction(
  deps: Pick<AcpStructuredTurnsDeps, 'lane' | 'agentName' | 'compaction'>,
  command: StructuredAgentSessionCommandRun,
  busy: () => boolean,
  dispatch: () => AgentSessionCommandAdmission
): Promise<AgentSessionCommandAdmission> {
  if (busy()) {
    throw new Error(`${deps.agentName} is still working`)
  }
  const { lane, compaction } = deps
  const agentTurn = lane.openTurnId
  // A backed-up journal must settle the earlier turn before the command can adopt the lane.
  if (lane.agentTurn.end() && agentTurn !== null) {
    await lane.whenTurnLeaves(agentTurn)
    if (busy()) {
      throw new Error(`${deps.agentName} is still working`)
    }
  }
  const capabilities = acpCompactionCapabilities(compaction.spec)
  if (
    !agentSessionCanCompact(capabilities, compaction.options.readCommands()) ||
    (command.instructions !== undefined && !capabilities.compactInstructions)
  ) {
    return {
      state: 'rejected' as const,
      ...agentSessionFailureWords(agentSessionFailureFact('commandRefused'), {
        surface: 'rejection',
        agentName: deps.agentName
      })
    }
  }
  return dispatch()
}
