import {
  WorkerDockSubscribe,
  WorkerDockRead,
  WorkerDockAcknowledge,
  WorkerDockResultRead,
  WorkerDockStop
} from '../../../../../shared/orchestration/dock/worker-dock'
import {
  defineOrchestrationMethod,
  defineOrchestrationStreamingMethod
} from './access/orchestration-method-access'
import {
  readWorkerDock,
  acknowledgeWorkerDock,
  readWorkerDockResult,
  workerDockSession
} from '../../../orchestration/dock/worker-dock-read'
import {
  refreshWorkerDockActivity,
  workerDockActivitySource
} from '../../../orchestration/dock/worker-dock-activity'
import { subscribeWorkerDock } from '../../../orchestration/dock/worker-dock-stream'
import { stopWorkerAndHelpers } from './worker/worker-stop'
import { isUserKeptWorkerTerminalOwner } from '../../../orchestration/db/worker-terminal/worker-terminal-user-keep'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import {
  acknowledgeClosedBotItemDispatches,
  readUnacknowledgedFailedBotItemUids
} from '../../../orchestration/dock/worker-dock-acknowledgment'
import { isOpenBotItemStatus } from '../../../../../shared/bots/bot-items'
import type { TavroRuntimeService } from '../../../tavro-runtime'
import { isPersonCaller } from './access/worker-approval-access'
import type { RpcContext } from '../../core'

const pendingBotItemReconciliations = new WeakMap<TavroRuntimeService, Promise<void>>()

function reconcileClosedBotItemDockFailures(runtime: TavroRuntimeService): void {
  if (pendingBotItemReconciliations.has(runtime)) {
    return
  }
  const db = runtime.getOrchestrationDb()
  const uids = readUnacknowledgedFailedBotItemUids(db)
  if (uids.length === 0) {
    return
  }
  const task = (async () => {
    try {
      if (!runtime.bots?.enabled?.() || !runtime.botItems) {
        return
      }
      const store = runtime.botItems.store()
      const closedUids: string[] = []
      for (const uid of uids) {
        const item = await store.get(uid)
        if (item && !isOpenBotItemStatus(item.status)) {
          closedUids.push(uid)
        }
      }
      if (closedUids.length > 0) {
        acknowledgeClosedBotItemDispatches(db, closedUids)
      }
    } catch {
      // Best-effort reconciliation; dock read still returns current orchestration state.
    } finally {
      pendingBotItemReconciliations.delete(runtime)
    }
  })()
  pendingBotItemReconciliations.set(runtime, task)
}

/** Clear and Stop are the person's: this computer's Tavro window, or a paired window or phone that
 *  says it is one. The tavro CLI, agents and a paired Tavro's forwarded calls are refused. */
function requireOwner({ ctx }: { ctx: RpcContext }): void {
  if (!isPersonCaller(ctx)) {
    throw new OrchestrationError(
      'owner_required',
      'Use Tavro to clear or stop workers in this dock.'
    )
  }
}

let sequence = 0
export const ORCHESTRATION_WORKER_DOCK_METHODS = [
  defineOrchestrationMethod({
    name: 'orchestration.workerDockRead',
    permission: 'workspace',
    access: { kind: 'localOnly', targets: { party: 'party' } },
    params: WorkerDockRead,
    handler: (request, { runtime }) => {
      const db = runtime.getOrchestrationDb()
      const source = workerDockSession(request.party)
      if (request.seed && !db.workerDockSources.needsSeed(source)) {
        return { revision: 0, expired: false, identities: [], rows: [], anchor: null }
      }
      if (!request.seed) {
        refreshWorkerDockActivity(db, request.party, runtime)
        reconcileClosedBotItemDockFailures(runtime)
      }
      const result = readWorkerDock(db, request)
      return result
    }
  }),
  defineOrchestrationMethod({
    name: 'orchestration.workerDockAcknowledge',
    permission: 'workspace',
    access: { kind: 'localOnly', targets: { party: 'party' }, rule: requireOwner },
    params: WorkerDockAcknowledge,
    handler: (request, { runtime }) => {
      acknowledgeWorkerDock(runtime.getOrchestrationDb(), request)
      return { acknowledged: request.acknowledged }
    }
  }),
  defineOrchestrationMethod({
    name: 'orchestration.workerDockResult',
    permission: 'workspace',
    access: { kind: 'localOnly', targets: { party: 'party', dispatch: 'dispatch' } },
    params: WorkerDockResultRead,
    handler: ({ party, dispatch }, { runtime }) =>
      readWorkerDockResult(runtime.getOrchestrationDb(), party, dispatch)
  }),
  defineOrchestrationMethod({
    name: 'orchestration.workerDockStop',
    permission: 'workspace',
    access: {
      kind: 'localOnly',
      targets: { party: 'party', dispatch: 'dispatch' },
      rule: requireOwner
    },
    params: WorkerDockStop,
    handler: async ({ party, dispatch }, { runtime, orchestrationMutation }) => {
      const db = runtime.getOrchestrationDb()
      const source = workerDockSession(party)
      if (db.getFederatedDispatch(dispatch)) {
        throw new OrchestrationError(
          'remote_owner_actions_unsupported',
          'Stop or clear this from the computer it runs on.'
        )
      }
      const fact = db.db
        .prepare('SELECT source FROM worker_dock_facts WHERE dispatch_id = ?')
        .get(dispatch)
      if (!fact || fact.source !== source) {
        throw new OrchestrationError(
          'dispatch_not_found',
          'This worker is not part of this source session.'
        )
      }
      // The person explicitly pressed Stop in the dock, which supersedes an earlier Keep open on that worker's tab.
      if (isUserKeptWorkerTerminalOwner(db, dispatch)) {
        const keptResource = db.getWorkerTerminalResourceByOwner(dispatch)
        if (keptResource?.pane_key) {
          db.allowWorkerTerminalAutoClose(keptResource.pane_key, () => null)
        }
      }
      // The worker-stop owner: a repeat joins the stop in flight or finds the worker settled.
      return stopWorkerAndHelpers(runtime, dispatch, orchestrationMutation)
    }
  }),
  defineOrchestrationStreamingMethod({
    name: 'orchestration.workerDockSubscribe',
    permission: 'workspace',
    access: { kind: 'localOnly', targets: { party: 'party' } },
    params: WorkerDockSubscribe,
    handler: (
      { party, includeRows, currentOnly },
      { runtime, signal, connectionId, requestId },
      emit
    ) =>
      new Promise<void>((resolve) => {
        if (signal?.aborted) {
          resolve()
          return
        }
        const key = `worker-dock:${connectionId ?? 'local'}:${++sequence}`
        const close = () => runtime.cleanupSubscription(key)
        const db = runtime.getOrchestrationDb()
        reconcileClosedBotItemDockFailures(runtime)
        const stop = subscribeWorkerDock(
          db,
          party,
          emit,
          workerDockActivitySource(db, party, runtime),
          includeRows !== false,
          currentOnly
        )
        runtime.registerSubscriptionCleanup(
          key,
          () => {
            stop()
            signal?.removeEventListener('abort', close)
            // A relay holds a stream's id until its end frame, as crew streams send.
            emit({ type: 'end' })
            resolve()
          },
          connectionId,
          // A phone ends this one stream by its request id (`orchestration.workerApprovalsUnsubscribe`).
          requestId
        )
        signal?.addEventListener('abort', close, { once: true })
        if (signal?.aborted) {
          close()
        }
      })
  })
]
