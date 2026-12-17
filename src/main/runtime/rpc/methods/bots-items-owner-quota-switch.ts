// Owner handover, wait or stop for a quota-blocked worker; handover starts the real replacement.
import { botItemEventId, isOpenBotItemStatus } from '../../../../shared/bots/bot-items'
import { BotItemsOwnerQuotaSwitch } from '../../../../shared/rpc-contract/bots-items-params'
import { BotItemError } from '../../../bots/bot-item-error'
import {
  buildQuotaSwitchStartParams,
  quotaSwitchCoordinator
} from '../../../bots/bot-worker-quota-switch'
import {
  getRemoteDispatch,
  type RemoteDispatchRow
} from '../../orchestration/db/remote-owned/remote-dispatch-records'
import { defineMethod } from '../core'
import { botItemOwnerActor } from './bots-caller-gates'
import { resolveItem } from './bots-items-write-support'
import {
  BOT_ITEM_OWNER_QUOTA_FALLBACK_METHOD,
  retryServer,
  retryWorktreeId,
  sessionAddress
} from './bots-items-owner-quota-fallback'
import { startWorker } from './orchestration/worker/worker-start-method'
import { stopWorkerAndHelpers } from './orchestration/worker/worker-stop'

function receiptDispatchId(result: unknown): string | null {
  if (!result || typeof result !== 'object' || !('dispatchId' in result)) {
    return null
  }
  const value = result.dispatchId
  return typeof value === 'string' && value ? value : null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export const BOT_ITEM_OWNER_QUOTA_SWITCH_METHOD = defineMethod({
  name: 'bots.items.owner.quotaSwitch',
  permission: 'workspace',
  params: BotItemsOwnerQuotaSwitch,
  handler: async (params, context) => {
    const actor = botItemOwnerActor(context)
    const { runtime } = context
    const { botItems } = runtime
    const store = botItems.store()
    const item = await resolveItem(store, params.item)
    if (item.ownerBotId !== params.botId) {
      throw new BotItemError('not_found', 'That item belongs to another bot.')
    }
    if (!isOpenBotItemStatus(item.status)) {
      throw new BotItemError('item_closed', `Item ${item.number} is closed.`)
    }
    if (!params.dispatchId) {
      throw new BotItemError('invalid_argument', 'Missing the stopped worker dispatch.')
    }
    if (params.action === 'wait') {
      return { action: 'wait' as const, ok: true as const }
    }
    const db = runtime.getOrchestrationDb()
    const dispatch = db.getDispatchContextById(params.dispatchId)
    const remote: RemoteDispatchRow | undefined = dispatch
      ? undefined
      : getRemoteDispatch(db, params.dispatchId)
    if (!dispatch && !remote) {
      throw new BotItemError(
        'not_found',
        `The stopped worker dispatch ${params.dispatchId} was not found.`
      )
    }
    if (params.action === 'stop') {
      const receipt = await stopWorkerAndHelpers(
        runtime,
        params.dispatchId,
        context.orchestrationMutation
      )
      const outcome = await store.ownerStatus(
        {
          uids: [item.uid],
          to: 'canceled',
          reason: 'Stopped from the quota switch card.',
          requestId: params.requestId
        },
        actor
      )
      botItems.changed([item])
      await botItems.sendOwedMail()
      const itemOutcome = outcome.items[0]
      return {
        action: 'stop' as const,
        state: receipt.state,
        eventId: itemOutcome?.eventId == null ? null : botItemEventId(itemOutcome.eventId)
      }
    }
    const choice = params.choice
    if (!choice) {
      throw new BotItemError('invalid_argument', 'Missing the selected switch route.')
    }
    const existing = db.getWorkerHandover(params.dispatchId)
    if (existing) {
      return {
        action: 'handover' as const,
        dispatchId: existing.handedOverTo.dispatchId,
        previousDispatchId: params.dispatchId,
        handover: existing,
        alreadyHandedOver: true
      }
    }
    const taskId = dispatch?.task_id ?? remote?.task_id
    const worktreeId = retryWorktreeId(db, params.dispatchId, params.worktreeId)
    if (!taskId || !worktreeId) {
      throw new BotItemError(
        'invalid_argument',
        'Could not determine the stopped worker task or workspace to hand over in.'
      )
    }
    const on = retryServer(db, params.dispatchId)
    const coordinator =
      dispatch && !on ? quotaSwitchCoordinator(db, params.dispatchId, worktreeId) : null
    // Remote or caller-less runs keep the existing bot-chat wake path, which runs worker-start there.
    if (!coordinator) {
      if (remote) {
        const creatorSessionId = remote.creator_tavro_session_id
        try {
          await BOT_ITEM_OWNER_QUOTA_FALLBACK_METHOD.handler(
            {
              botId: params.botId,
              item: params.item,
              dispatchId: params.dispatchId,
              ...(params.worktreeId ? { worktreeId: params.worktreeId } : {}),
              ...(params.taskTitle ? { taskTitle: params.taskTitle } : {}),
              requestId: params.requestId,
              choice
            },
            context
          )
        } catch (error) {
          throw new BotItemError('invalid_argument', errorMessage(error))
        }
        return {
          action: 'handover' as const,
          dispatchId: null,
          previousDispatchId: params.dispatchId,
          handover: null,
          wokeBot: true,
          from: creatorSessionId ? sessionAddress(creatorSessionId) : null
        }
      }
      throw new BotItemError(
        'invalid_argument',
        'Could not resolve the original coordinator to hand the worker over.'
      )
    }
    let startParams
    try {
      startParams = buildQuotaSwitchStartParams({
        from: coordinator.from,
        taskId,
        dispatchId: params.dispatchId,
        worktreeId,
        choice
      })
    } catch (error) {
      throw new BotItemError('invalid_argument', errorMessage(error))
    }
    let receipt: unknown
    try {
      receipt = await startWorker(startParams, {
        runtime,
        orchestrationMutation: context.orchestrationMutation,
        orchestrationCompatibilityEvidence: context.orchestrationCompatibilityEvidence,
        orchestrationCaller: coordinator.caller
      })
    } catch (error) {
      throw new BotItemError('invalid_argument', errorMessage(error))
    }
    const newDispatchId = receiptDispatchId(receipt)
    if (!newDispatchId) {
      throw new BotItemError('invalid_argument', 'The replacement worker did not start.')
    }
    let handover = db.getWorkerHandover(params.dispatchId)
    if (!handover) {
      // The start succeeded; converge the old worker if the handover hook did not record one.
      await stopWorkerAndHelpers(runtime, params.dispatchId, context.orchestrationMutation).catch(
        () => undefined
      )
    }
    try {
      await store.linkStartedWorker(item.uid, newDispatchId, {
        botId: item.ownerBotId,
        chatId: item.chatId
      })
    } catch {
      // The link is also caught up from orchestration's own record when the dispatch notice lands.
    }
    botItems.changed([item])
    await botItems.sendOwedMail()
    handover = db.getWorkerHandover(params.dispatchId) ?? handover
    return {
      action: 'handover' as const,
      dispatchId: newDispatchId,
      previousDispatchId: params.dispatchId,
      handover,
      alreadyHandedOver: false
    }
  }
})
