import type { StructuredAgentSessionIdleDeath } from '../../../../native-chat/agent-session-wire/observations/structured-agent-session-request-failures'
import { chatWorkerDispatches } from './chat-worker-error-escalation'
import type { WorkerTurnStopReportDeps } from './worker-turn-stop-report'
import { observeWorker } from './worker-presence-report'
import { isWorkerStartOrStopUndecided } from '../lifecycle/worker-exit-observation'
import type { OrchestrationDb } from '../../db/orchestration-db'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { structuredWorkerSession } from '../../terminal-authority/structured-sessions/structured-worker-authority'
import { sessionIdFromStructuredWorkerIncarnation } from '../../terminal-authority/structured-sessions/structured-worker-incarnation'
import { isStructuredWorkerHandle } from '../../../../../shared/orchestration/workers/structured-worker-handle'

/** End the attempt only. The owned chat stays available to worker-read and follow-up mail. */
export function settleExitedChatWorker(
  db: OrchestrationDb,
  dispatchId: string,
  death?: StructuredAgentSessionIdleDeath
) {
  const host = getStructuredAgentSessionHost()
  const dispatch = db.getDispatchContextById(dispatchId)
  const root = sessionIdFromStructuredWorkerIncarnation(dispatch?.process_incarnation)
  if (
    !host ||
    !root ||
    !dispatch?.process_incarnation ||
    !dispatch?.assignee_handle ||
    !isStructuredWorkerHandle(dispatch.assignee_handle)
  ) {
    return
  }
  const running = structuredWorkerSession({ sessionId: root })
  if (running.kind !== 'here') {
    return
  }
  const { sessionId, record } = running
  const owner = record.ownerObservation
  if (death && (sessionId !== death.sessionId || owner.deathEvidence?.ownerFence !== death.fence)) {
    return
  }
  if (
    owner.claimStatus !== 'released' ||
    !owner.deathEvidence ||
    host.reads.agentStarting(sessionId)
  ) {
    return
  }
  const summary = host.readStatusSummary(sessionId)
  const continuation = summary?.usageLimitContinue?.state
  if (
    summary?.hostExecutionOwned ||
    summary?.restartResume ||
    continuation === 'scheduled' ||
    continuation === 'waiting'
  ) {
    return
  }
  const status = db.failDispatch(dispatchId, 'Chat provider exited without worker_done', {
    workerProcessExited: true,
    terminationReason: 'exited',
    expectedOwnedWorker: {
      handle: dispatch.assignee_handle,
      incarnation: dispatch.process_incarnation
    }
  })?.status
  return status === 'failed' || status === 'circuit_broken' ? status : undefined
}

/** The request failure already spoke for a running turn. Only idle deaths need a report. */
export function reportChatWorkerProviderDeath(
  death: StructuredAgentSessionIdleDeath,
  deps: WorkerTurnStopReportDeps
): void {
  try {
    const db = deps.getDb()
    if (!db) {
      return
    }
    for (const { dispatch, from } of chatWorkerDispatches(death.sessionId, db)) {
      if (isWorkerStartOrStopUndecided(db.getWorkerDispatch(dispatch.id)?.state)) {
        continue
      }
      if (death.requestReported) {
        settleExitedChatWorker(db, dispatch.id, death)
        continue
      }
      observeWorker(
        db,
        { kind: 'local', dispatch },
        {
          presence: 'gone',
          settle: () => settleExitedChatWorker(db, dispatch.id, death),
          fence: `${death.sessionId}:${death.fence}`,
          legacyStopKey: `exit:${death.sessionId}:${death.fence}`,
          gone: {
            from,
            reason: 'exited',
            ...(death.reason ? { cause: death.reason } : {}),
            restartsOnMail: true,
            lastOutput: undefined
          }
        },
        deps
      )
    }
  } catch (error) {
    console.warn('[orchestration] chat worker exit report failed', death.sessionId, error)
  }
}
