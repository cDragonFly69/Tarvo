// Quota-stopped bot workers with an item to continue on, their dismissal state, and confirmation.
import { useCallback, useMemo, useRef } from 'react'
import { botRefKey, callBotRpc } from '@/lib/bot-hosts'
import { useNow } from '@/lib/window-activity/use-now'
import type { Bot } from '../../../../shared/bot-types'
import type { BotItem } from '../../../../shared/bots/bot-items'
import { botItemGroupOf, botItemStaleDays } from '../../../../shared/bots/bot-item-groups'
import {
  collectBotWorkerQuotaFallbacks,
  type BotWorkerQuotaFallbackBlock,
  type BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useBotChatTree } from './use-bot-chat-tree'
import { useBotUsageLimitStops } from './use-bot-usage-limit-stops'
import {
  dismissBotQuotaFallback,
  useDismissedBotQuotaFallbacks
} from './bot-quota-fallback-dismissals'

const NO_ITEMS: readonly BotItem[] = []
const NO_BLOCKS: readonly BotWorkerQuotaFallbackBlock[] = []

export function useBotWorkerQuotaFallbacks(
  bot: Bot | null,
  items: readonly BotItem[] = NO_ITEMS
): {
  fallbacks: readonly BotWorkerQuotaFallbackBlock[]
  /** Fallbacks that are not already counted as Needs-you items. */
  fallbackNeedsYouCount: number
  submit: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
  dismiss: (blockId: string) => void
} {
  const tree = useBotChatTree(bot)
  const workers = useMemo(
    () =>
      tree.chats.flatMap((chat) =>
        [...chat.running, ...chat.finished].map((worker) => ({
          dispatchId: worker.dispatchId,
          sessionId: worker.chatSessionId ?? null,
          title: worker.title,
          agent: worker.agent,
          worktreeId: worker.worktreeId
        }))
      ),
    [tree.chats]
  )
  const homeWorkspace = bot ? folderWorkspaceKey(bot.folderWorkspaceId) : null
  const workspaceIds = useMemo(
    () => [
      ...(homeWorkspace ? [homeWorkspace] : []),
      ...new Set(workers.flatMap((worker) => (worker.worktreeId ? [worker.worktreeId] : [])))
    ],
    [homeWorkspace, workers]
  )
  const stops = useBotUsageLimitStops(bot, workspaceIds)
  const now = useNow(60_000)
  const botKey = bot ? botRefKey(bot) : null
  const dismissed = useDismissedBotQuotaFallbacks(botKey)
  const all = useMemo(
    () => (bot ? collectBotWorkerQuotaFallbacks({ stops, workers, items, now }) : NO_BLOCKS),
    [bot, stops, workers, items, now]
  )
  const fallbacks = useMemo(
    () => (dismissed.size === 0 ? all : all.filter((block) => !dismissed.has(block.id))),
    [all, dismissed]
  )
  const fallbackNeedsYouCount = useMemo(() => {
    if (!bot) {
      return 0
    }
    const byUid = new Map(items.map((item) => [item.uid, item]))
    const staleDays = botItemStaleDays(bot.itemsStale)
    return fallbacks.filter((block) => {
      const item = byUid.get(block.itemUid)
      return !item || botItemGroupOf(item, staleDays, now) !== 'needs_you'
    }).length
  }, [bot, fallbacks, items, now])
  const requestIds = useRef(new Map<string, string>())
  const submit = useCallback(
    async (
      block: BotWorkerQuotaFallbackBlock,
      choice: BotWorkerQuotaFallbackChoice
    ): Promise<void> => {
      if (!bot) {
        throw new Error('No bot to continue the worker for.')
      }
      const requestKey = [
        block.id,
        block.itemUid,
        block.dispatchId,
        choice.agent,
        choice.providerId ?? '',
        choice.accountId ?? '',
        choice.model,
        choice.effort ?? ''
      ].join('\n')
      let requestId = requestIds.current.get(requestKey)
      if (!requestId) {
        requestId = createNonSecureContextUuid()
        requestIds.current.set(requestKey, requestId)
      }
      await callBotRpc(bot, 'bots.items.owner.quotaFallback', {
        botId: bot.id,
        item: block.itemUid,
        dispatchId: block.dispatchId,
        ...(block.worktreeId ? { worktreeId: block.worktreeId } : {}),
        taskTitle: block.taskTitle,
        requestId,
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
  const dismiss = useCallback(
    (blockId: string): void => {
      if (botKey) {
        dismissBotQuotaFallback(botKey, blockId)
      }
    },
    [botKey]
  )
  return { fallbacks, fallbackNeedsYouCount, submit, dismiss }
}
