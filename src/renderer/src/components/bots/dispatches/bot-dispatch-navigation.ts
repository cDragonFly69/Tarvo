import { useMemo, useSyncExternalStore } from 'react'
import { botTarget } from '@/lib/bot-hosts'
import { botWorkerRowOpener } from '../bot-worker-open'
import { useAppStore } from '@/store'
import { findWorktreeById } from '@/store/github/refresh/worktree-refresh'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { selectFolderAncestors, botOfFolders } from '../use-worktree-bot'
import { setBotSettingsPlace } from '../settings-view/bot-settings-place'
import { openBotItem } from '../items/bot-item-open'
import type { Bot } from '../../../../../shared/bot-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { BotDispatchEntry } from './bot-dispatches-model'
// Lightweight external store for the Bot Dispatches drawer open state and return-to-Bot navigation.
type DrawerListener = () => void
const drawerListeners = new Set<DrawerListener>()
let openDrawerBotKey: string | null = null

export type BotReturnOrigin = {
  botId: string
  botHostId: ExecutionHostId
  botName: string
  itemUid?: string | null
  title?: string
  subsessionWorktreeId: string
}

let activeReturnOrigin: BotReturnOrigin | null = null
// A fresh [] per snapshot loops useSyncExternalStore in useAppStoreWithHostStatuses.
const NO_ANCESTOR_FOLDERS: readonly FolderWorkspace[] = []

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
  const worktree = useAppStore((s) => (worktreeId ? findWorktreeById(s, worktreeId) : null))
  const ancestorFolders = useAppStoreWithHostStatuses((s, statuses) =>
    worktree ? selectFolderAncestors(s, statuses, worktree) : NO_ANCESTOR_FOLDERS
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
    const botTag =
      worktree && 'bot' in worktree && typeof worktree.bot === 'string' ? worktree.bot.trim() : null
    if (botTag) {
      return (
        bots.find((b) => b.id === botTag || b.name.trim().toLowerCase() === botTag.toLowerCase()) ??
        null
      )
    }
    return null
  }, [worktreeId, bots, explicitOrigin, ancestorFolders, worktree])
}

export function openBotDispatchItemDetail(bot: Bot, itemUid: string | null): void {
  setBotDispatchesDrawerOpen(null)
  setBotSettingsPlace('panel', null)
  openBotItem(bot, itemUid)
}

export function drillIntoBotDispatch(
  bot: Bot,
  entry: Pick<BotDispatchEntry, 'worktreeId' | 'worker' | 'itemUid' | 'title'>
): void {
  const { worktreeId, worker } = entry
  setBotDispatchesDrawerOpen(null)
  if (worktreeId) {
    setBotSubsessionReturnOrigin({
      botId: bot.id,
      botHostId: bot.hostId,
      botName: bot.name,
      subsessionWorktreeId: worktreeId,
      itemUid: entry.itemUid,
      title: entry.title
    })
  }
  const open = worker && botWorkerRowOpener(worker, botTarget(bot))
  if (open) {
    return open()
  }
  if (!worktreeId) {
    return
  }
  const store = useAppStore.getState()
  store.setActiveWorktree(worktreeId)
  // Always prioritize the Agent chat tab over any lingering Setup terminal tab in historical worker workspaces.
  const unifiedTabs = store.unifiedTabsByWorktree?.[worktreeId] ?? []
  const agentTab = unifiedTabs.find((tab) => tab.contentType === 'agent-session')
  if (agentTab && typeof store.setActiveTab === 'function') {
    store.setActiveTab(agentTab.id)
  }
}
