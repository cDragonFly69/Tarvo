import { useMemo, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import { selectFolderAncestors, botOfFolders } from '../use-worktree-bot'
import { useBotWorkerWorkspaceStatuses, useBotWorkerWorkspaces } from '../use-bot-worker-statuses'
import { openBotItem } from '../items/bot-item-open'
import { useBotItems } from '../items/use-bot-items'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { WorktreeStatus } from '../../../../../shared/worktree/row-display/worktree-status-rollup'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { botDispatchSessionId, resolveBotDispatchProjectName } from './bot-dispatch-attribution'

export type BotDispatchBucket = 'running' | 'needs-you' | 'completed'

export type BotDispatchEntry = {
  id: string
  worktreeId: string
  botId: string
  itemUid: string | null
  title: string
  projectName: string | null
  agentType: string | null
  status: WorktreeStatus | 'idle'
  bucket: BotDispatchBucket
  summary: string | null
  updatedAt: number
  /** The dispatched chat session, for route metadata resolution. Absent when no chat tab exists. */
  sessionId?: string | null
  /** Launch / status identity metadata; filled when the projection has it. */
  model?: string | null
  effort?: string | null
  providerLabel?: string | null
  routeProviderId?: string | null
  startedAt?: number | null
  settledAt?: number | null
}

export type GroupedBotDispatches = {
  running: readonly BotDispatchEntry[]
  needsYou: readonly BotDispatchEntry[]
  completed: readonly BotDispatchEntry[]
  activeCount: number
  totalCount: number
}

export function classifyDispatchBucket(
  status: WorktreeStatus | 'idle' | undefined
): BotDispatchBucket {
  if (status === 'permission' || status === 'unconfirmed' || status === 'failed') {
    return 'needs-you'
  }
  if (status === 'working' || status === 'monitoring') {
    return 'running'
  }
  return 'completed'
}

export function groupBotDispatches(entries: readonly BotDispatchEntry[]): GroupedBotDispatches {
  const running: BotDispatchEntry[] = []
  const needsYou: BotDispatchEntry[] = []
  const completed: BotDispatchEntry[] = []

  const sorted = [...entries].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  for (const entry of sorted) {
    if (entry.bucket === 'running') {
      running.push(entry)
    } else if (entry.bucket === 'needs-you') {
      needsYou.push(entry)
    } else {
      completed.push(entry)
    }
  }

  return {
    running,
    needsYou,
    completed,
    activeCount: running.length,
    totalCount: sorted.length
  }
}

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

function findItemUidForWorktree(
  worktree: Pick<Worktree, 'id' | 'displayName' | 'branch'>,
  items: readonly BotItem[]
): string | null {
  const candidates = new Set(
    [worktree.displayName?.trim(), worktree.branch?.trim()]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.toLowerCase())
  )
  for (const item of items) {
    if (candidates.has(item.title.trim().toLowerCase())) {
      return item.uid
    }
    for (const link of item.links) {
      if (
        link.kind === 'dispatch' &&
        link.title &&
        candidates.has(link.title.trim().toLowerCase())
      ) {
        return item.uid
      }
    }
  }
  return null
}

/**
 * Live projection of all dispatched child sessions for a given Bot, ready for Layer 1
 * (inline activity strip), Layer 2 (needs-you composer bar), and Layer 3 (dispatches drawer).
 */
const EMPTY_WORKTREES: readonly Worktree[] = []
const EMPTY_ITEMS: readonly BotItem[] = []

export function useBotDispatches(bot: Bot | null): GroupedBotDispatches {
  const home = useAppStore((s) =>
    bot ? (selectFolderWorkspaceOnHost(s, bot.folderWorkspaceId, bot.hostId) ?? null) : null
  )
  const repos = useAppStore((s) => s.repos)
  const repoById = useMemo(() => new Map(repos.map((r) => [r.id, r])), [repos])
  const emptyHome = useMemo(
    () => ({ id: '', path: '', name: '', createdAt: 0 }) as unknown as FolderWorkspace,
    []
  )
  const { childWorktrees } = useBotWorkerWorkspaces(home ?? emptyHome)
  const effectiveWorktrees = home ? childWorktrees : EMPTY_WORKTREES
  const workspaceIds = useMemo(() => effectiveWorktrees.map((w) => w.id), [effectiveWorktrees])
  const statusById = useBotWorkerWorkspaceStatuses(workspaceIds)
  const projection = useAppStore((s) => s.agentStatusByPaneKey.projection)
  const tabsByWorktree = useAppStore((s) => s.unifiedTabsByWorktree)
  const itemsRead = useBotItems(bot)
  const botItems = itemsRead.read?.items ?? EMPTY_ITEMS

  return useMemo(() => {
    if (!bot || effectiveWorktrees.length === 0) {
      return groupBotDispatches([])
    }
    const entries: BotDispatchEntry[] = effectiveWorktrees.map((worktree) => {
      const status = statusById.get(worktree.id) ?? 'idle'
      const bucket = classifyDispatchBucket(status)
      const rootKeys = projection.display.roots(worktree.id)
      const leadRow = rootKeys.length > 0 ? projection.row(rootKeys[0]!) : undefined
      const title =
        leadRow?.entry.prompt?.trim() ||
        worktree.displayName?.trim() ||
        worktree.branch?.trim() ||
        worktree.id
      const summary =
        leadRow?.entry.lastAssistantMessage?.trim() ||
        leadRow?.entry.toolName?.trim() ||
        (bucket === 'needs-you'
          ? '等待你的确认'
          : bucket === 'running'
            ? '正在执行任务…'
            : '已完成')
      const updatedAt =
        leadRow?.entry.stateStartedAt || leadRow?.startedAt || worktree.lastActivityAt || 0
      const sessionId = botDispatchSessionId(tabsByWorktree, worktree.id)
      const startedAt = leadRow?.startedAt ?? leadRow?.entry.stateStartedAt ?? null

      return {
        id: `${worktree.hostId ?? 'local'}:${worktree.id}`,
        worktreeId: worktree.id,
        botId: bot.id,
        itemUid: findItemUidForWorktree(worktree, botItems),
        title,
        projectName: resolveBotDispatchProjectName(worktree, repoById),
        agentType: leadRow?.agentType ?? null,
        status,
        bucket,
        summary,
        updatedAt,
        sessionId,
        model: leadRow?.entry.model ?? null,
        startedAt,
        settledAt: bucket === 'completed' ? (leadRow?.entry.turnEndedAt ?? updatedAt) : null
      }
    })
    return groupBotDispatches(entries)
  }, [bot, effectiveWorktrees, statusById, projection, tabsByWorktree, repoById, botItems])
}

export function openBotDispatchItemDetail(bot: Bot, itemUid: string | null): void {
  setBotDispatchesDrawerOpen(null)
  if (itemUid) {
    openBotItem(bot, itemUid)
    return
  }
  const { setRightSidebarTab, setRightSidebarOpen } = useAppStore.getState()
  setRightSidebarTab('bot-activity')
  setRightSidebarOpen(true)
}

export function drillIntoBotDispatch(bot: Bot, worktreeId: string): void {
  setBotSubsessionReturnOrigin({
    botId: bot.id,
    botHostId: bot.hostId,
    botName: bot.name,
    subsessionWorktreeId: worktreeId
  })
  setBotDispatchesDrawerOpen(null)
  const store = useAppStore.getState()
  store.setActiveWorktree(worktreeId)
  // Always prioritize the Agent chat tab over any lingering Setup terminal tab in historical worker workspaces.
  const unifiedTabs = store.unifiedTabsByWorktree?.[worktreeId] ?? []
  const agentTab = unifiedTabs.find((tab) => tab.contentType === 'agent-session')
  if (agentTab && typeof store.setActiveTab === 'function') {
    store.setActiveTab(agentTab.id)
  }
}
