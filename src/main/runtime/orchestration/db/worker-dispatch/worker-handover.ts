import type { OrchestrationDb } from '../orchestration-db'
import type { WorkerDispatchRow } from '../orchestration-records'
import {
  parseWorkerHandover,
  WORKER_HANDOVER_REASONS,
  type WorkerHandover
} from '../../../../../shared/workers/worker-handover'
import { detectBotWorkerQuotaExhaustion } from '../../../../../shared/bots/bot-worker-quota-detection'

/** Stores the handover on the superseded worker once; a repeat keeps the first recorded target. */
export function recordWorkerHandover(
  this: OrchestrationDb,
  dispatchId: string,
  handover: WorkerHandover
): boolean {
  const json = JSON.stringify(handover)
  const result = this.db
    .prepare(
      `UPDATE worker_dispatches
          SET handover_json = ?, updated_at = datetime('now')
        WHERE dispatch_id = ? AND handover_json IS NULL`
    )
    .run(json, dispatchId)
  if (result.changes > 0) {
    this.workerDockSources?.changedDispatch(dispatchId)
  }
  return result.changes > 0
}

export function getWorkerHandover(
  this: OrchestrationDb,
  dispatchId: string
): WorkerHandover | null {
  const row = this.db
    .prepare('SELECT handover_json FROM worker_dispatches WHERE dispatch_id = ?')
    .get(dispatchId) as { handover_json: string | null } | undefined
  return parseWorkerHandover(row?.handover_json)
}

export type ItemHandoverCandidate = {
  dispatchId: string
  workerState: WorkerDispatchRow['state'] | null
  dispatchStatus: string | null
  lastFailure: string | null
  lastError: string | null
  result: string | null
}

/** Why a worker being superseded is stopping, as far as its durable rows tell. */
export function handoverReasonOf(
  candidate: Pick<
    ItemHandoverCandidate,
    'workerState' | 'dispatchStatus' | 'lastFailure' | 'lastError' | 'result'
  >,
  explicit: boolean
): WorkerHandover['reason'] {
  const succeeded =
    candidate.workerState === 'succeeded' || candidate.dispatchStatus === 'completed'
  const quota =
    !succeeded &&
    detectBotWorkerQuotaExhaustion({
      error: candidate.lastError,
      reason: candidate.lastFailure,
      text: candidate.result
    })
  if (quota) {
    return 'quota-paused'
  }
  if (
    candidate.workerState === 'failed' ||
    candidate.dispatchStatus === 'failed' ||
    candidate.dispatchStatus === 'circuit_broken'
  ) {
    return 'failed'
  }
  if (candidate.dispatchStatus === 'pending' || candidate.workerState === 'starting') {
    return 'waiting'
  }
  return explicit ? 'superseded' : 'waiting'
}

/** The newest un-handed-over worker of an item that stopped or paused, for an implicit handover. */
export function findItemHandoverCandidate(
  this: OrchestrationDb,
  originRef: string,
  excludeDispatchId?: string
): ItemHandoverCandidate | null {
  const rows = this.db
    .prepare(
      `SELECT d.id AS dispatchId, d.status AS dispatchStatus, d.last_failure AS lastFailure,
              w.state AS workerState, w.last_error AS lastError, w.handover_json AS handoverJson,
              t.result AS result, t.status AS taskStatus
         FROM dispatch_contexts d
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
         LEFT JOIN tasks t ON t.id = d.task_id
        WHERE d.origin_ref = ?
        ORDER BY d.rowid DESC
        LIMIT 30`
    )
    .all(originRef) as {
    dispatchId: string
    dispatchStatus: string | null
    lastFailure: string | null
    workerState: WorkerDispatchRow['state'] | null
    lastError: string | null
    handoverJson: string | null
    result: string | null
    taskStatus: string | null
  }[]
  for (const row of rows) {
    if (row.dispatchId === excludeDispatchId || row.handoverJson) {
      continue
    }
    // A successful worker is history, even when its result text mentions quota.
    if (
      row.workerState === 'succeeded' ||
      row.dispatchStatus === 'completed' ||
      row.taskStatus === 'completed'
    ) {
      continue
    }
    const quota = detectBotWorkerQuotaExhaustion({
      error: row.lastError,
      reason: row.lastFailure,
      text: row.result
    })
    const stopped =
      row.workerState === 'failed' ||
      row.workerState === 'stopped' ||
      row.workerState === 'abandoned' ||
      row.dispatchStatus === 'failed' ||
      row.dispatchStatus === 'circuit_broken'
    if (stopped || quota) {
      return {
        dispatchId: row.dispatchId,
        workerState: row.workerState,
        dispatchStatus: row.dispatchStatus,
        lastFailure: row.lastFailure,
        lastError: row.lastError,
        result: row.result
      }
    }
  }
  return null
}

export type WorkerHandoverStoreMethods = {
  recordWorkerHandover: typeof recordWorkerHandover
  getWorkerHandover: typeof getWorkerHandover
  findItemHandoverCandidate: typeof findItemHandoverCandidate
}

export function attachWorkerHandoverStore(ctor: { prototype: object }): void {
  Object.assign(ctor.prototype, {
    recordWorkerHandover,
    getWorkerHandover,
    findItemHandoverCandidate
  })
}

export function isWorkerHandoverReason(value: unknown): value is WorkerHandover['reason'] {
  return WORKER_HANDOVER_REASONS.includes(value as WorkerHandover['reason'])
}
