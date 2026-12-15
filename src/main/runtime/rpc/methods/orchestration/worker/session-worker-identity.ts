// Launch and structured-session route metadata for a session worker, for its identity label.
import type { AgentSessionConversationView } from '../../../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { workerLaunchSelection } from '../../../../orchestration/workers/launch/worker-launch-observation'

function requestedLaunch(db: OrchestrationDb, dispatchId: string) {
  const options = db.getWorkerDispatch(dispatchId)?.start_options
  try {
    const parsed: unknown = options ? JSON.parse(options) : null
    const record =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as { agent?: unknown; launch?: unknown })
        : {}
    const launch = workerLaunchSelection(record.launch)
    return {
      agent:
        launch.agent ??
        (typeof record.agent === 'string' && record.agent.trim() ? record.agent : null),
      model: launch.model,
      effort: launch.effort
    }
  } catch {
    return { agent: null, model: null, effort: null }
  }
}

function stringOption(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

export function workerSessionIdentity(
  db: OrchestrationDb,
  dispatchId: string,
  record: AgentSessionConversationView | null
): {
  agent: string | null
  routeProviderId: string | null
  model: string | null
  effort: string | null
} {
  const requested = requestedLaunch(db, dispatchId)
  const route = record?.ccSwitch?.route
  return {
    agent: requested.agent,
    routeProviderId: route?.providerId ?? null,
    model: stringOption(record?.options?.model) ?? route?.model ?? requested.model,
    effort: stringOption(record?.options?.effort) ?? route?.effort ?? requested.effort
  }
}
