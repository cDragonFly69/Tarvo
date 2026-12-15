import { TAVRO_SESSION_ADDRESS_PREFIX } from '../../../../shared/agent-session/identity/tavro-session-address-prefix'
import { botItemEventId, isOpenBotItemStatus } from '../../../../shared/bots/bot-items'
import { botWorkerQuotaFallbackComment } from '../../../../shared/bots/bot-worker-quota-fallback'
import { BotItemsOwnerQuotaFallback } from '../../../../shared/rpc-contract/bots-items-params'
import { BotItemError } from '../../../bots/bot-item-error'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { defineMethod } from '../core'
import { botItemOwnerActor } from './bots-caller-gates'
import { resolveItem } from './bots-items-write-support'

function startedWorktreeId(startOptions: string | undefined): string | undefined {
  if (!startOptions) {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(startOptions)
    if (typeof parsed === 'object' && parsed !== null && 'resolvedWorktreeId' in parsed) {
      const value = parsed.resolvedWorktreeId
      return typeof value === 'string' && value ? value : undefined
    }
  } catch {
    return undefined
  }
  return undefined
}

function retryWorktreeId(
  db: OrchestrationDb,
  dispatchId: string,
  requested: string | undefined
): string | undefined {
  const worker = db.getWorkerDispatch(dispatchId)
  return (
    worker?.worktree_id ??
    startedWorktreeId(worker?.start_options) ??
    (requested && requested.trim() ? requested.trim() : undefined)
  )
}

function sessionAddress(chatId: string): string {
  return chatId.startsWith(TAVRO_SESSION_ADDRESS_PREFIX)
    ? chatId
    : `${TAVRO_SESSION_ADDRESS_PREFIX}${chatId}`
}

export const BOT_ITEM_OWNER_QUOTA_FALLBACK_METHOD = defineMethod({
  name: 'bots.items.owner.quotaFallback',
  permission: 'workspace',
  params: BotItemsOwnerQuotaFallback,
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
      throw new BotItemError('invalid_argument', 'Missing the stopped worker dispatch to retry.')
    }
    const db = runtime.getOrchestrationDb()
    const dispatch = db.getDispatchContextById(params.dispatchId)
    if (!dispatch) {
      throw new BotItemError(
        'not_found',
        `The stopped worker dispatch ${params.dispatchId} was not found.`
      )
    }
    const worktreeId = retryWorktreeId(db, params.dispatchId, params.worktreeId)
    if (!worktreeId) {
      throw new BotItemError(
        'invalid_argument',
        'Could not determine the stopped worker workspace to retry in.'
      )
    }
    let text: string
    try {
      text = botWorkerQuotaFallbackComment({
        taskTitle: params.taskTitle ?? item.title,
        target: {
          from: sessionAddress(dispatch.creator_tavro_session_id ?? item.chatId),
          taskId: dispatch.task_id,
          dispatchId: params.dispatchId,
          worktree: worktreeId.startsWith('id:') ? worktreeId : `id:${worktreeId}`,
          choice: params.choice
        }
      })
    } catch (error) {
      throw new BotItemError(
        'invalid_argument',
        error instanceof Error ? error.message : 'Invalid fallback selection.'
      )
    }
    const result = await store.ownerStatus(
      { uids: [item.uid], to: 'working', comment: text, requestId: params.requestId },
      actor
    )
    botItems.changed([item])
    await botItems.sendOwedMail()
    const outcome = result.items[0]
    return {
      eventId: outcome?.eventId == null ? null : botItemEventId(outcome.eventId),
      woke: outcome?.woke ?? false
    }
  }
})
