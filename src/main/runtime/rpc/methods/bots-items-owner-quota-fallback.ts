import { TAVRO_SESSION_ADDRESS_PREFIX } from '../../../../shared/agent-session/identity/tavro-session-address-prefix'
import { botItemEventId, isOpenBotItemStatus } from '../../../../shared/bots/bot-items'
import { botWorkerQuotaFallbackComment } from '../../../../shared/bots/bot-worker-quota-fallback'
import { BotItemsOwnerQuotaFallback } from '../../../../shared/rpc-contract/bots-items-params'
import { BotItemError } from '../../../bots/bot-item-error'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import {
  getRemoteDispatch,
  type RemoteDispatchRow
} from '../../orchestration/db/remote-owned/remote-dispatch-records'
import { getRemoteRunLink } from '../../orchestration/db/remote-owned/remote-run-links'
import { defineMethod } from '../core'
import { botItemOwnerActor } from './bots-caller-gates'
import { resolveItem } from './bots-items-write-support'

type StartOptionsMeta = { worktreeId?: string; server?: string }

function startOptionsMeta(startOptions: string | undefined): StartOptionsMeta {
  if (!startOptions) {
    return {}
  }
  try {
    const parsed: unknown = JSON.parse(startOptions)
    if (typeof parsed !== 'object' || parsed === null) {
      return {}
    }
    const record = parsed as Record<string, unknown>
    const text = (key: string): string | undefined => {
      const value = record[key]
      return typeof value === 'string' && value.trim() ? value.trim() : undefined
    }
    return {
      worktreeId: text('resolvedWorktreeId'),
      server: text('serverName') ?? text('on')
    }
  } catch {
    return {}
  }
}

export function retryWorktreeId(
  db: OrchestrationDb,
  dispatchId: string,
  requested: string | undefined
): string | undefined {
  const worker = db.getWorkerDispatch(dispatchId)
  return (
    worker?.worktree_id ??
    startOptionsMeta(worker?.start_options).worktreeId ??
    db.getFederatedDispatch(dispatchId)?.remote_worktree_id ??
    getRemoteDispatch(db, dispatchId)?.worktree_id ??
    (requested && requested.trim() ? requested.trim() : undefined)
  )
}

export function retryServer(db: OrchestrationDb, dispatchId: string): string | undefined {
  const worker = db.getWorkerDispatch(dispatchId)
  const fromOptions = startOptionsMeta(worker?.start_options).server
  if (fromOptions) {
    return fromOptions
  }
  const federated = db.getFederatedDispatch(dispatchId)
  if (federated) {
    return federated.environment_name || federated.environment_id || undefined
  }
  const remote = getRemoteDispatch(db, dispatchId)
  if (!remote) {
    return undefined
  }
  const link = getRemoteRunLink(db, remote.conversation_id)
  return link?.server_name?.trim() || remote.environment_id || undefined
}

export function sessionAddress(chatId: string): string {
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
    const remote: RemoteDispatchRow | undefined = dispatch
      ? undefined
      : getRemoteDispatch(db, params.dispatchId)
    if (!dispatch && !remote) {
      throw new BotItemError(
        'not_found',
        `The stopped worker dispatch ${params.dispatchId} was not found.`
      )
    }
    const taskId = dispatch?.task_id ?? remote?.task_id
    const creatorSessionId = dispatch?.creator_tavro_session_id ?? remote?.creator_tavro_session_id
    if (!taskId) {
      throw new BotItemError(
        'not_found',
        `The stopped worker dispatch ${params.dispatchId} has no task to retry.`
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
      const on = retryServer(db, params.dispatchId)
      text = botWorkerQuotaFallbackComment({
        taskTitle: params.taskTitle ?? item.title,
        target: {
          from: sessionAddress(creatorSessionId ?? item.chatId),
          taskId,
          dispatchId: params.dispatchId,
          worktree: worktreeId.startsWith('id:') ? worktreeId : `id:${worktreeId}`,
          ...(on ? { on } : {}),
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
