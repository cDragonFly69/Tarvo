// Quota-stopped bot workers that have an item to continue on, and the owner's fallback confirmation.
import { useCallback, useMemo } from 'react'
import { callBotRpc } from '@/lib/bot-hosts'
import { useNow } from '@/lib/window-activity/use-now'
import type { Bot } from '../../../../shared/bot-types'
import type { BotItem } from '../../../../shared/bots/bot-items'
import {
  collectBotWorkerQuotaFallbacks,
  type BotWorkerQuotaFallbackBlock,
  type BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { useBotChatTree } from './use-bot-chat-tree'
import { useBotUsageLimitStops } from './use-bot-usage-limit-stops'

const NO_ITEMS: readonly BotItem[] = []

export function useBotWorkerQuotaFallbacks(
  bot: Bot,
  items: readonly BotItem[] = NO_ITEMS
): {
  fallbacks: readonly BotWorkerQuotaFallbackBlock[]
  submit: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
} {
  const tree = useBotChatTree(bot)
  const workers = useMemo(
    () => tree.chats.flatMap((chat) => [...chat.running, ...chat.finished]),
    [tree.chats]
  )
  const workspaceIds = useMemo(
    () => [
      folderWorkspaceKey(bot.folderWorkspaceId),
      ...new Set(workers.flatMap((worker) => (worker.worktreeId ? [worker.worktreeId] : [])))
    ],
    [bot.folderWorkspaceId, workers]
  )
  const stops = useBotUsageLimitStops(bot, workspaceIds)
  const now = useNow(60_000)
  const fallbacks = useMemo(
    () => collectBotWorkerQuotaFallbacks({ stops, workers, items, now }),
    [stops, workers, items, now]
  )
  const submit = useCallback(
    async (
      block: BotWorkerQuotaFallbackBlock,
      choice: BotWorkerQuotaFallbackChoice
    ): Promise<void> => {
      await callBotRpc(bot, 'bots.items.owner.quotaFallback', {
        botId: bot.id,
        item: block.itemUid,
        dispatchId: block.dispatchId,
        taskTitle: block.taskTitle,
        choice: {
          agent: choice.agent,
          model: choice.model,
          ...(choice.providerId ? { providerId: choice.providerId } : {}),
          ...(choice.accountId ? { accountId: choice.accountId } : {}),
          ...(choice.effort ? { effort: choice.effort } : {}),
          ...(choice.providerName ? { providerName: choice.providerName } : {}),
          ...(choice.accountName ? { accountName: choice.accountName } : {})
        }
      })
    },
    [bot]
  )
  return { fallbacks, submit }
}
