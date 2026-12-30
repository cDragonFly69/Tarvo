// Opening an item from anywhere (its panel row, a chat's chip, a dispatch): the bot's Home chat shows it
// over the conversation. The ask names its bot and is taken once, however often the chat remounts.
import { useEffect, useSyncExternalStore } from 'react'
import { openBotHomeTabById } from '@/lib/bot-catalog'
import { botRefKey, type BotRef } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'

type Request = { bot: string; uid: string | null }

let request: Request | null = null
/** The item each bot's Home shows now, for the panel row that opened it. */
const shownByBot = new Map<string, string>()
const listeners = new Set<() => void>()

function announce(): void {
  listeners.forEach((listener) => listener())
}

/** A null uid returns to the conversation with the overview beside it. */
export function openBotItem(bot: BotRef, uid: string | null): void {
  request = { bot: botRefKey(bot), uid }
  if (uid === null) {
    useAppStore.getState().setRightSidebarTab('bot-activity')
    useAppStore.getState().setRightSidebarOpen(true)
  } else {
    void openBotHomeTabById(bot).catch((error: unknown) =>
      console.error('Failed to open the bot chat for its item:', error)
    )
  }
  announce()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Takes the ask for an item of `bot`, once, and opens the item or the overview for a null uid. */
export function useBotItemOpenRequest(bot: BotRef, open: (uid: string | null) => void): void {
  const pending = useSyncExternalStore(subscribe, () => request)
  const key = botRefKey(bot)
  useEffect(() => {
    if (pending && pending.bot === key && request === pending) {
      request = null
      announce()
      open(pending.uid)
    }
  }, [pending, key, open])
}

export function useShownBotItem(bot: BotRef): string | null {
  const key = botRefKey(bot)
  return useSyncExternalStore(subscribe, () => shownByBot.get(key) ?? null)
}

export function usePublishShownBotItem(bot: BotRef, uid: string | null): void {
  const key = botRefKey(bot)
  useEffect(() => {
    if (!uid) {
      return
    }
    shownByBot.set(key, uid)
    announce()
    return () => {
      shownByBot.delete(key)
      announce()
    }
  }, [key, uid])
}
