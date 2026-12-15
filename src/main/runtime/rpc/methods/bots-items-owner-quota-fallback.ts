import { botItemEventId, isOpenBotItemStatus } from '../../../../shared/bots/bot-items'
import { botWorkerQuotaFallbackComment } from '../../../../shared/bots/bot-worker-quota-fallback'
import { BotItemsOwnerQuotaFallback } from '../../../../shared/rpc-contract/bots-items-params'
import { BotItemError } from '../../../bots/bot-item-error'
import { defineMethod } from '../core'
import { botItemOwnerActor } from './bots-caller-gates'
import { resolveItem } from './bots-items-write-support'

export const BOT_ITEM_OWNER_QUOTA_FALLBACK_METHOD = defineMethod({
  name: 'bots.items.owner.quotaFallback',
  permission: 'workspace',
  params: BotItemsOwnerQuotaFallback,
  handler: async (params, context) => {
    const actor = botItemOwnerActor(context)
    const { botItems } = context.runtime
    const store = botItems.store()
    const item = await resolveItem(store, params.item)
    if (item.ownerBotId !== params.botId) {
      throw new BotItemError('not_found', 'That item belongs to another bot.')
    }
    if (!isOpenBotItemStatus(item.status)) {
      throw new BotItemError('item_closed', `Item ${item.number} is closed.`)
    }
    const text = botWorkerQuotaFallbackComment({
      taskTitle: params.taskTitle ?? item.title,
      dispatchId: params.dispatchId ?? null,
      choice: params.choice
    })
    const result = await store.ownerStatus(
      { uids: [item.uid], to: 'working', comment: text },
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
