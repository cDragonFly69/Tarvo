// Builds the worker-start handover for a quota-blocked worker, reusing the retry/route validation.
import type { BotWorkerQuotaFallbackChoice } from '../../shared/bots/bot-worker-quota-fallback'
import { botWorkerQuotaFallbackStartParams } from '../../shared/bots/bot-worker-quota-fallback-retry'
import { WorkerStartParams } from '../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import {
  formatTavroSessionAddress,
  isTavroSessionId
} from '../../shared/agent-session/identity/tavro-session-address'
import {
  runCoordinatorKey,
  type OrchestrationEntryCaller
} from '../runtime/orchestration/addressing/orchestration-caller-identity'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'

export type QuotaSwitchStartParams = ReturnType<typeof WorkerStartParams.parse>

/** The coordinator identity that owned the old dispatch's Run, as a worker-start caller. */
export function quotaSwitchCoordinator(
  db: OrchestrationDb,
  dispatchId: string,
  worktreeId: string
): { from: string; caller: OrchestrationEntryCaller } | null {
  const dispatch = db.getDispatchContextById(dispatchId)
  const run = dispatch ? db.getRun(dispatch.run_id) : undefined
  if (!dispatch || !run) {
    return null
  }
  const key = runCoordinatorKey(run)
  const from =
    key.terminalHandle ??
    (key.tavroSessionId ? formatTavroSessionAddress(key.tavroSessionId) : null)
  if (!from) {
    return null
  }
  const sessionId = key.tavroSessionId ?? dispatch.creator_tavro_session_id
  const tavroSessionId =
    sessionId && isTavroSessionId(sessionId) ? sessionId : (key.tavroSessionId ?? null)
  const caller = {
    address: from,
    terminalHandle: key.terminalHandle,
    paneKey: key.paneKey,
    tavroSessionId,
    sessionId: tavroSessionId ?? from,
    workspaceId: worktreeId
  } as unknown as OrchestrationEntryCaller
  return { from, caller }
}

/** The validated `worker-start --supersede` params for the selected route. */
export function buildQuotaSwitchStartParams(input: {
  from: string
  taskId: string
  dispatchId: string
  worktreeId: string
  on?: string
  choice: BotWorkerQuotaFallbackChoice
}): QuotaSwitchStartParams {
  const base = botWorkerQuotaFallbackStartParams({
    from: input.from,
    taskId: input.taskId,
    dispatchId: input.dispatchId,
    worktree: input.worktreeId.startsWith('id:') ? input.worktreeId : `id:${input.worktreeId}`,
    ...(input.on ? { on: input.on } : {}),
    choice: input.choice
  })
  const parsed = WorkerStartParams.parse({ ...base, supersede: input.dispatchId })
  return parsed
}
