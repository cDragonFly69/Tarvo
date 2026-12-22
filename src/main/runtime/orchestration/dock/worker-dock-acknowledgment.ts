import type { z } from 'zod'
import type { OrchestrationDb } from '../db/orchestration-db'
import type { WorkerDockAcknowledge } from '../../../../shared/orchestration/dock/worker-dock'
import { runLifecycleWriteTransaction } from '../db/lifecycle-write-transaction-runner'
import { workerDockSession } from './worker-dock-source'
import { OrchestrationError } from '../orchestration-error'

export function acknowledgeWorkerDock(
  db: OrchestrationDb,
  request: z.infer<typeof WorkerDockAcknowledge>
): void {
  const source = workerDockSession(request.party)
  let changed = false
  runLifecycleWriteTransaction(db.db, 'worker_dock_acknowledge', () => {
    for (const { dispatchId } of request.settlements) {
      if (db.getFederatedDispatch(dispatchId)) {
        throw new OrchestrationError(
          'remote_owner_actions_unsupported',
          'Stop or clear this from the computer it runs on.'
        )
      }
    }
    for (const { dispatchId, settlement } of request.settlements) {
      if (request.acknowledged) {
        const worker = db.db
          .prepare(`INSERT OR IGNORE INTO worker_dock_acknowledgments(source, dispatch_id, settlement)
          SELECT source, dispatch_id, settlement FROM worker_dock_facts
          WHERE source = ? AND dispatch_id = ? AND settlement = ? AND state IN ('failed', 'stopped', 'abandoned')`)
          .run(source, dispatchId, settlement)
        changed ||= worker.changes > 0
        if (db.workerDockSources.hasProviderFailures(source)) {
          const provider = db.db
            .prepare(`INSERT OR IGNORE INTO worker_dock_acknowledgments(source, dispatch_id, settlement)
            SELECT source, id, settlement FROM worker_dock_provider_failures
            WHERE source = ? AND id = ? AND settlement = ?`)
            .run(source, dispatchId, settlement)
          changed ||= provider.changes > 0
        }
      } else {
        const restored = db.db
          .prepare(
            `DELETE FROM worker_dock_acknowledgments WHERE source = ? AND dispatch_id = ? AND settlement = ?`
          )
          .run(source, dispatchId, settlement)
        changed ||= restored.changes > 0
      }
    }
  })
  if (changed) {
    db.workerDockSources.acknowledgmentChanged(source, !request.acknowledged)
  }
  db.crewChanges.notify(new Set(['topology']))
}

/** Acknowledges unacknowledged failed/stopped dispatches whose bot item (`bot-item:<uid>`) was closed. */
export function acknowledgeClosedBotItemDispatches(
  db: OrchestrationDb,
  closedItemUids: readonly string[]
): number {
  const refs = [...new Set(closedItemUids.filter(Boolean).map((uid) => `bot-item:${uid}`))]
  if (refs.length === 0) {
    return 0
  }
  const refsJson = JSON.stringify(refs)
  let totalChanges = 0
  const affectedSources = new Set<string>()
  runLifecycleWriteTransaction(db.db, 'worker_dock_acknowledge_closed_items', () => {
    const candidates = db.db
      .prepare(
        `SELECT f.source, f.dispatch_id, f.settlement
         FROM worker_dock_facts f
         JOIN dispatch_contexts d ON d.id = f.dispatch_id
         WHERE f.source IS NOT NULL
           AND f.settlement IS NOT NULL
           AND f.state IN ('failed', 'stopped', 'abandoned')
           AND d.origin_ref IN (SELECT value FROM json_each(?))
           AND NOT EXISTS (
             SELECT 1 FROM worker_dock_acknowledgments a
             WHERE a.source = f.source AND a.dispatch_id = f.dispatch_id AND a.settlement = f.settlement
           )`
      )
      .all(refsJson) as { source: string; dispatch_id: string; settlement: string }[]
    if (candidates.length === 0) {
      return
    }
    const insert = db.db.prepare(
      `INSERT OR IGNORE INTO worker_dock_acknowledgments(source, dispatch_id, settlement)
       VALUES (?, ?, ?)`
    )
    for (const row of candidates) {
      const result = insert.run(row.source, row.dispatch_id, row.settlement)
      if (result.changes > 0) {
        totalChanges += Number(result.changes)
        affectedSources.add(row.source)
      }
    }
  })
  if (totalChanges > 0) {
    for (const source of affectedSources) {
      db.workerDockSources.acknowledgmentChanged(source, false)
    }
    db.crewChanges.notify(new Set(['topology']))
  }
  return totalChanges
}

/** Lists bot item UIDs referenced by unacknowledged failed dispatches in the dock. */
export function readUnacknowledgedFailedBotItemUids(db: OrchestrationDb): string[] {
  const rows = db.db
    .prepare(
      `SELECT DISTINCT substr(d.origin_ref, 10) AS uid
       FROM worker_dock_facts f
       JOIN dispatch_contexts d ON d.id = f.dispatch_id
       WHERE f.state = 'failed'
         AND f.settlement IS NOT NULL
         AND d.origin_ref LIKE 'bot-item:%'
         AND NOT EXISTS (
           SELECT 1 FROM worker_dock_acknowledgments a
           WHERE a.source = f.source AND a.dispatch_id = f.dispatch_id AND a.settlement = f.settlement
         )`
    )
    .all() as { uid: string }[]
  return rows.map((row) => row.uid).filter(Boolean)
}

/** Best-effort dock acknowledgment when changed bot items transition to a closed status. */
export function acknowledgeClosedBotItemChanges(
  getDb: () => OrchestrationDb,
  items: readonly { uid: string; status?: string }[]
): void {
  const closedUids = items
    .filter((item) => item.status === 'done' || item.status === 'canceled')
    .map((item) => item.uid)
  if (closedUids.length === 0) {
    return
  }
  try {
    acknowledgeClosedBotItemDispatches(getDb(), closedUids)
  } catch {
    // Best-effort when a test harness omits orchestration DB.
  }
}
