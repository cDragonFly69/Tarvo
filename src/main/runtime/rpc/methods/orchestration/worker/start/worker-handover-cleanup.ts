// Stops a superseded worker, cancels its quota auto-continue, and releases its session on handover.
import type { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import type { WorkerDispatchRow } from '../../../../../orchestration/db/orchestration-records'
import { WORKER_SETTLED_STATES } from '../../../../../orchestration/terminal-authority/release/worker-terminal-ownership'
import type { TavroRuntimeService } from '../../../../../tavro-runtime'
import type { RpcContext } from '../../../../core'
import { chatAssigneeSessionId } from '../../../../../orchestration/workers/lifecycle/chat-assignee'
import { resolveStructuredWorkerForDispatch } from '../../structured-workers/orchestration-structured-worker-lifecycle'
import { getStructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { cancelWorkerStartWait } from './readiness/worker-start-waits'
import { stopWorkerAndHelpers } from '../worker-stop'
import { completeWorkerTerminalRelease } from '../release/worker-release-completion'

export type WorkerHandoverHost = {
  journalReads: (sessionId: string) => Promise<{
    usageLimitCut(): Promise<{ turnItemId: string; resetsAt?: number } | null>
  }>
  usageLimitContinue: {
    cancel(input: {
      sessionId: string
      turnItemId: string
      resetsAt: number
      cancelled?: boolean
    }): Promise<void>
  }
}

/** Cancels the old worker chat's usage-limit automatic continue so a handover never wakes it. */
export async function cancelHandoverUsageLimitAutoContinue(
  host: WorkerHandoverHost | null,
  sessionId: string | null
): Promise<boolean> {
  if (!host || !sessionId) {
    return false
  }
  const cut = await (await host.journalReads(sessionId)).usageLimitCut()
  if (!cut) {
    return false
  }
  await host.usageLimitContinue.cancel({
    sessionId,
    turnItemId: cut.turnItemId,
    resetsAt: cut.resetsAt ?? 0,
    cancelled: true
  })
  return true
}

function oldChatSessionId(db: OrchestrationDb, dispatchId: string): string | null {
  const structured = resolveStructuredWorkerForDispatch(db, dispatchId)
  if (structured) {
    return structured.sessionId
  }
  const dispatch = db.getDispatchContextById(dispatchId)
  return (
    chatAssigneeSessionId(dispatch?.assignee_handle) ?? dispatch?.assignee_tavro_session_id ?? null
  )
}

async function cancelAutoContinueForOldWorker(
  runtime: TavroRuntimeService,
  db: OrchestrationDb,
  dispatchId: string
): Promise<void> {
  const sessionId = oldChatSessionId(db, dispatchId)
  if (!sessionId) {
    return
  }
  try {
    await runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
    const host = getStructuredAgentSessionHost()
    await cancelHandoverUsageLimitAutoContinue(host ?? null, sessionId)
  } catch (error) {
    console.warn(
      '[orchestration] handover could not cancel the old worker auto-continue',
      dispatchId,
      error
    )
  }
}

type OldWorkerRow = Pick<WorkerDispatchRow, 'state'>

/** Stops or releases the old worker and clears mail/auto-continue that could wake it again. */
export async function cleanupSupersededWorker(args: {
  runtime: TavroRuntimeService
  db: OrchestrationDb
  oldDispatchId: string
  mutation: RpcContext['orchestrationMutation']
}): Promise<void> {
  const { runtime, db, oldDispatchId, mutation } = args
  cancelWorkerStartWait(oldDispatchId)
  try {
    runtime.withdrawStaleChatMail([`dispatch:${oldDispatchId}`])
  } catch (error) {
    console.warn(
      '[orchestration] handover could not withdraw old worker mail',
      oldDispatchId,
      error
    )
  }
  await cancelAutoContinueForOldWorker(runtime, db, oldDispatchId)
  const worker: OldWorkerRow | undefined = db.getWorkerDispatch(oldDispatchId)
  if (!worker) {
    return
  }
  try {
    if (!WORKER_SETTLED_STATES.includes(worker.state)) {
      const stopMutation = mutation
        ? { ...mutation, requestId: `${mutation.requestId}:handover:${oldDispatchId}` }
        : undefined
      await stopWorkerAndHelpers(runtime, oldDispatchId, stopMutation)
      return
    }
    const requested = db.requestWorkerTerminalRelease(oldDispatchId)
    if (requested.disposition === 'requested') {
      await completeWorkerTerminalRelease({
        runtime,
        db,
        dispatchId: oldDispatchId,
        resource: requested.resource
      })
    }
  } catch (error) {
    console.warn('[orchestration] handover cleanup of the old worker failed', oldDispatchId, error)
  }
}
