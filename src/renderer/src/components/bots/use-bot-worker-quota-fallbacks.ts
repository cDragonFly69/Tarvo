import { useTranslate } from '@/i18n/use-translate'
// Quota-stopped bot workers with an item to continue on, their dismissal state, and confirmation.
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { botRefKey } from '@/lib/bot-hosts'
import { useNow } from '@/lib/window-activity/use-now'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'
import type { BotItem } from '../../../../shared/bots/bot-items'
import { botItemGroupOf, botItemStaleDays } from '../../../../shared/bots/bot-item-groups'
import {
  collectBotWorkerQuotaFallbacks,
  type BotWorkerQuotaFallbackBlock,
  type BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import {
  decideWorkerQuotaSwitch,
  workerQuotaSwitchChoice
} from '../../../../shared/bots/worker-quota-switch'
import { resolveWorkerQuotaSwitchPolicy } from '../../../../shared/settings/worker-quota-switch-policy'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useBotChatTree } from './use-bot-chat-tree'
import { useBotUsageLimitStops } from './use-bot-usage-limit-stops'
import {
  dismissBotQuotaFallback,
  useDismissedBotQuotaFallbacks
} from './bot-quota-fallback-dismissals'
import { useWorkerQuotaSwitchCatalogs } from './use-worker-quota-switch-catalog'
import {
  callWorkerQuotaSwitch,
  claimWorkerQuotaAutoSwitch,
  workerQuotaSwitchRequestKey,
  type WorkerQuotaSwitchResult
} from './worker-quota-switch-actions'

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
    choice: BotWorkerQuotaFallbackChoice,
    options?: { automatic?: boolean }
  ) => Promise<void>
  wait: (block: BotWorkerQuotaFallbackBlock) => Promise<WorkerQuotaSwitchResult>
  stop: (block: BotWorkerQuotaFallbackBlock) => Promise<void>
  dismiss: (blockId: string) => void
} {
  const t = useTranslate()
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
  const requestIdFor = useCallback(
    (
      block: BotWorkerQuotaFallbackBlock,
      action: 'handover' | 'wait' | 'stop',
      choice?: BotWorkerQuotaFallbackChoice
    ): string => {
      const requestKey = workerQuotaSwitchRequestKey(block, action, choice)
      let requestId = requestIds.current.get(requestKey)
      if (!requestId) {
        requestId = createNonSecureContextUuid()
        requestIds.current.set(requestKey, requestId)
      }
      return requestId
    },
    []
  )
  const submit = useCallback(
    async (
      block: BotWorkerQuotaFallbackBlock,
      choice: BotWorkerQuotaFallbackChoice,
      options?: { automatic?: boolean }
    ): Promise<void> => {
      if (!bot) {
        throw new Error(t('bots.quotaFallback.noBot', 'The bot for this task is unavailable.'))
      }
      await callWorkerQuotaSwitch(bot, block, {
        action: 'handover',
        choice,
        ...(options?.automatic ? { automatic: true } : {}),
        requestId: requestIdFor(block, 'handover', choice)
      })
    },
    [bot, requestIdFor, t]
  )
  const wait = useCallback(
    async (block: BotWorkerQuotaFallbackBlock): Promise<WorkerQuotaSwitchResult> => {
      if (!bot) {
        throw new Error(t('bots.quotaFallback.noBot', 'The bot for this task is unavailable.'))
      }
      const result = await callWorkerQuotaSwitch(bot, block, {
        action: 'wait',
        requestId: requestIdFor(block, 'wait')
      })
      if (result.scheduled !== false) {
        await useAppStore.getState().updateSettings({ nativeChatAutoContinueAfterUsageLimit: true })
      }
      return result
    },
    [bot, requestIdFor, t]
  )
  const stop = useCallback(
    async (block: BotWorkerQuotaFallbackBlock): Promise<void> => {
      if (!bot) {
        throw new Error(t('bots.quotaFallback.noBot', 'The bot for this task is unavailable.'))
      }
      await callWorkerQuotaSwitch(bot, block, {
        action: 'stop',
        requestId: requestIdFor(block, 'stop')
      })
    },
    [bot, requestIdFor, t]
  )
  const dismiss = useCallback(
    (blockId: string): void => {
      if (botKey) {
        dismissBotQuotaFallback(botKey, blockId)
      }
    },
    [botKey]
  )

  const policy = useAppStore((state) => resolveWorkerQuotaSwitchPolicy(state.settings))
  const catalogs = useWorkerQuotaSwitchCatalogs(all)
  useEffect(() => {
    // Wait for the provider/model catalog before judging who has quota left.
    if (!bot || catalogs.loading) {
      return
    }
    for (const block of all) {
      const catalog = catalogs.byBlockId.get(block.id)
      if (!catalog || catalog.blockId !== block.id || catalog.loading) {
        continue
      }
      const decision = decideWorkerQuotaSwitch({
        policy,
        blockAgent: block.agent,
        candidates: catalog.candidates
      })
      if (decision.action !== 'handover') {
        continue
      }
      if (!claimWorkerQuotaAutoSwitch(block.id)) {
        continue
      }
      const choice = workerQuotaSwitchChoice(decision.candidate)
      void submit(block, choice, { automatic: true }).catch((error: unknown) => {
        console.warn('[bots] automatic quota handover failed', error)
      })
    }
  }, [all, bot, catalogs, policy, submit])

  return { fallbacks, fallbackNeedsYouCount, submit, wait, stop, dismiss }
}
