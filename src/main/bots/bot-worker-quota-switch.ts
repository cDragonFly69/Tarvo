// Builds the worker-start handover for a quota-blocked worker, reusing the retry/route validation.
import type { z } from 'zod'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { BotWorkerQuotaFallbackChoice } from '../../shared/bots/bot-worker-quota-fallback'
import type { BotItemsOwnerQuotaSwitch } from '../../shared/rpc-contract/bots-items-params'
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
import type { DispatchContextRow } from '../runtime/orchestration/db/orchestration-records'
import { chatAssigneeSessionId } from '../runtime/orchestration/workers/lifecycle/chat-assignee'
import { resolveStructuredWorkerForDispatch } from '../runtime/rpc/methods/orchestration/structured-workers/orchestration-structured-worker-lifecycle'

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

export type QuotaSwitchParams = z.infer<typeof BotItemsOwnerQuotaSwitch>

/** Arms the stopped worker's current usage-limit cut to continue at resetsAt. */
export async function armQuotaWait(input: {
  params: QuotaSwitchParams
  runtime: { ensureStructuredAgentSessionHost(): Promise<void> }
  db: OrchestrationDb
  dispatch: DispatchContextRow | undefined
}): Promise<{
  action: 'wait'
  ok: true
  scheduled: boolean
  sessionId?: string
  resetsAt?: number
  reason?: string
}> {
  const { params, runtime, db, dispatch } = input
  const structured = dispatch ? resolveStructuredWorkerForDispatch(db, params.dispatchId!) : null
  const sessionId =
    structured?.sessionId ??
    (dispatch
      ? (chatAssigneeSessionId(dispatch.assignee_handle) ?? dispatch.assignee_tavro_session_id)
      : null)
  if (!sessionId) {
    return { action: 'wait', ok: true, scheduled: false, reason: 'no-session' }
  }
  await runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
  const host = getStructuredAgentSessionHost()
  if (!host) {
    return { action: 'wait', ok: true, scheduled: false, sessionId, reason: 'host-unavailable' }
  }
  try {
    const armed = await host.usageLimitContinue.arm(sessionId)
    return {
      action: 'wait',
      ok: true,
      sessionId,
      scheduled: armed.armed,
      ...(armed.resetsAt !== undefined ? { resetsAt: armed.resetsAt } : {}),
      ...(armed.armed ? {} : { reason: 'no-cut' })
    }
  } catch (error) {
    return {
      action: 'wait',
      ok: true,
      sessionId,
      scheduled: false,
      reason: error instanceof Error ? error.message : String(error)
    }
  }
}
