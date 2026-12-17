import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { useAccessRequests } from '@/lib/bot-access-requests'
import type { Bot } from '../../../../shared/bot-types'
import type { HostAccessRequest } from '@/lib/bot-access-requests'
import {
  botNeedsYouCount,
  botNow,
  type BotNeed,
  type BotNow
} from '../../../../shared/bots/bot-now'
import { useListedBotItemsNeedingOwner } from '@/lib/bot-catalog'
import { usePublishBotNeedsYou } from './bot-needs-you-published'
import { structuredAgentSessionStatusPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { useBotActivity } from './use-bot-activity'
import { useBotChatTree } from './use-bot-chat-tree'
import { useBotConnectorEntries, type BotConnectorEntry } from './bot-connector-entries'
import { usePairedServerAsks } from './use-paired-server-asks'
import type { BotItem } from '../../../../shared/bots/bot-items'
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import { useBotItems } from './items/use-bot-items'
import { useBotWorkerQuotaFallbacks } from './use-bot-worker-quota-fallbacks'
import type { WorkerQuotaSwitchResult } from './worker-quota-switch-actions'

const NO_ITEMS: readonly BotItem[] = []

export type BotNowView = BotNow<BotConnectorEntry, HostAccessRequest> & {
  submitQuotaFallback: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
  waitQuotaFallback: (block: BotWorkerQuotaFallbackBlock) => Promise<WorkerQuotaSwitchResult>
  stopQuotaFallback: (block: BotWorkerQuotaFallbackBlock) => Promise<void>
  dismissQuotaFallback: (blockId: string) => void
}
export type BotNeedView = BotNeed<BotConnectorEntry, HostAccessRequest>

/** What needs the owner and what is working, for the panel header, Activity tab and list, and panel toggle. */
export function useBotNow(bot: Bot | null): BotNowView {
  const activity = useBotActivity(bot)
  const itemsRead = useBotItems(bot).read
  const quota = useBotWorkerQuotaFallbacks(bot, itemsRead?.items ?? NO_ITEMS)
  const chatState = useAppStore((s) =>
    bot?.chatSessionId
      ? (s.agentStatusByPaneKey.get(structuredAgentSessionStatusPaneKey(bot.chatSessionId))
          ?.state ?? null)
      : null
  )
  const { chats } = useBotChatTree(bot)
  const waitingSideChats = useMemo(
    () =>
      chats.flatMap((chat) =>
        chat.origin === 'side' && chat.live === 'needs-you' && !chat.closed
          ? [{ sessionId: chat.chatId, title: chat.title }]
          : []
      ),
    [chats]
  )
  const entries = useBotConnectorEntries(bot)
  const connectors = useMemo(() => entries.filter((entry) => entry.needsOwner), [entries])
  const requests = useAccessRequests()
  const botId = bot?.id ?? null
  const hostId = bot?.hostId ?? null
  const accessRequests = useMemo(
    () => requests.filter((request) => request.botId === botId && request.hostId === hostId),
    [requests, botId, hostId]
  )
  const pairedAsks = usePairedServerAsks(bot)
  const now = useMemo(
    () =>
      botNow({
        activity,
        chatState,
        connectors,
        accessRequests,
        waitingSideChats,
        pairedAsks,
        quotaFallbacks: quota.fallbacks,
        quotaFallbackNeedsYou: quota.fallbackNeedsYouCount
      }),
    [
      activity,
      chatState,
      connectors,
      accessRequests,
      waitingSideChats,
      pairedAsks,
      quota.fallbacks,
      quota.fallbackNeedsYouCount
    ]
  )
  return useMemo(
    () => ({
      ...now,
      submitQuotaFallback: quota.submit,
      waitQuotaFallback: quota.wait,
      stopQuotaFallback: quota.stop,
      dismissQuotaFallback: quota.dismiss
    }),
    [now, quota.submit, quota.wait, quota.stop, quota.dismiss]
  )
}

/** The bot's Needs you count, unfiltered (`botNeedsYouCount`): the Items tab badge, the panel toggle,
 *  the header's dot and its line's count all read this. */
export function useBotNeedsYouCount(bot: Bot | null, now: Pick<BotNowView, 'needsYou'>): number {
  // The host's own count, sent with each items change: no surface reads the item list for it.
  const count = botNeedsYouCount(now.needsYou, useListedBotItemsNeedingOwner(bot) ?? 0)
  // The sidebar row and Cmd+J say this number too, without reads of their own.
  usePublishBotNeedsYou(bot, count)
  return count
}
