import { useMemo, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { selectFolderAncestors, botOfFolders } from '../use-worktree-bot'
import type { Bot } from '../../../../../shared/bot-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

// Lightweight external store for the Bot Dispatches drawer open state and return-to-Bot navigation.
type DrawerListener = () => void
const drawerListeners = new Set<DrawerListener>()
let openDrawerBotKey: string | null = null

export type BotReturnOrigin = {
  botId: string
  botHostId: ExecutionHostId
  botName: string
  subsessionWorktreeId: string
}

let activeReturnOrigin: BotReturnOrigin | null = null

function emitDrawerChange(): void {
  for (const listener of drawerListeners) {
    listener()
  }
}

function subscribeDrawer(listener: DrawerListener): () => void {
  drawerListeners.add(listener)
  return () => {
    drawerListeners.delete(listener)
  }
}

export function getBotDrawerKey(bot: Pick<Bot, 'id' | 'hostId'>): string {
  return `${bot.hostId}:${bot.id}`
}

export function setBotDispatchesDrawerOpen(botKey: string | null): void {
  if (openDrawerBotKey === botKey) {
    return
  }
  openDrawerBotKey = botKey
  emitDrawerChange()
}

export function toggleBotDispatchesDrawer(botKey: string): void {
  setBotDispatchesDrawerOpen(openDrawerBotKey === botKey ? null : botKey)
}

export function useBotDispatchesDrawerOpen(botKey: string | null): boolean {
  const current = useSyncExternalStore(
    subscribeDrawer,
    () => openDrawerBotKey,
    () => openDrawerBotKey
  )
  return botKey !== null && current === botKey
}

export function setBotSubsessionReturnOrigin(origin: BotReturnOrigin | null): void {
  activeReturnOrigin = origin
  emitDrawerChange()
}

export function useBotSubsessionReturnOrigin(worktreeId: string | null): BotReturnOrigin | null {
  const origin = useSyncExternalStore(
    subscribeDrawer,
    () => activeReturnOrigin,
    () => activeReturnOrigin
  )
  if (!worktreeId || !origin || origin.subsessionWorktreeId !== worktreeId) {
    return null
  }
  return origin
}

/**
 * Resolves the owning live Bot for a dispatched sub-session worktree, checking:
 * 1) explicit drill-in return origin
 * 2) worktree lineage under a Bot's home folder
 * 3) `worktree.bot` metadata matching a live Bot
 */
export function useOwningBotForSubsession(worktreeId: string | null): Bot | null {
  const botsEnabled = useBotsEnabled()
  const bots = useBots(botsEnabled)
  const explicitOrigin = useBotSubsessionReturnOrigin(worktreeId)
  const worktree = useAppStore((s) => {
    if (!worktreeId) {
      return null
    }
    for (const list of Object.values(s.worktreesByRepo)) {
      const found = list.find((w) => w.id === worktreeId)
      if (found) {
        return found
      }
    }
    return null
  })
  const ancestorFolders = useAppStoreWithHostStatuses((s, statuses) =>
    worktree ? selectFolderAncestors(s, statuses, worktree) : []
  )

  return useMemo(() => {
    if (!worktreeId || bots.length === 0) {
      return null
    }
    if (explicitOrigin) {
      const matched = bots.find(
        (b) => b.id === explicitOrigin.botId && b.hostId === explicitOrigin.botHostId
      )
      if (matched) {
        return matched
      }
    }
    const fromFolders = botOfFolders(ancestorFolders, bots)
    if (fromFolders) {
      return fromFolders
    }
    const botTag = (worktree as { bot?: string } | null)?.bot?.trim()
    if (botTag) {
      return (
        bots.find((b) => b.id === botTag || b.name.trim().toLowerCase() === botTag.toLowerCase()) ??
        null
      )
    }
    return null
  }, [worktreeId, bots, explicitOrigin, ancestorFolders, worktree])
}
