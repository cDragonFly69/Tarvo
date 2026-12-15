import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import { useBotWorkerWorkspaceStatuses, useBotWorkerWorkspaces } from '../use-bot-worker-statuses'
import { openBotItem } from '../items/bot-item-open'
import { useBotItems } from '../items/use-bot-items'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { WorktreeStatus } from '../../../../../shared/worktree/row-display/worktree-status-rollup'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import {
  botDispatchSessionId,
  findBotDispatchItemUid,
  resolveBotDispatchProjectName
} from './bot-dispatch-attribution'
import {
  dispatchEntrySummary,
  dispatchEntryTitle,
  type BotDispatchBucket
} from './bot-dispatch-copy'
import { setBotDispatchesDrawerOpen, setBotSubsessionReturnOrigin } from './bot-dispatches-store'

export type { BotDispatchBucket } from './bot-dispatch-copy'
export type { BotReturnOrigin } from './bot-dispatches-store'
export {
  getBotDrawerKey,
  setBotDispatchesDrawerOpen,
  setBotSubsessionReturnOrigin,
  toggleBotDispatchesDrawer,
  useBotDispatchesDrawerOpen,
  useBotSubsessionReturnOrigin,
  useOwningBotForSubsession
} from './bot-dispatches-store'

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
  // Subscribe only to the child worktrees' dispatched chat sessions, as one stable string.
  const sessionIdsKey = useAppStore((s) =>
    effectiveWorktrees
      .map((worktree) => botDispatchSessionId(s.unifiedTabsByWorktree, worktree.id) ?? '')
      .join('\u0000')
  )
  const sessionIds = useMemo(
    () => (sessionIdsKey ? sessionIdsKey.split('\u0000') : []),
    [sessionIdsKey]
  )
  const itemsRead = useBotItems(bot)
  const botItems = itemsRead.read?.items ?? EMPTY_ITEMS

  return useMemo(() => {
    if (!bot || effectiveWorktrees.length === 0) {
      return groupBotDispatches([])
    }
    const entries: BotDispatchEntry[] = effectiveWorktrees.map((worktree, index) => {
      const status = statusById.get(worktree.id) ?? 'idle'
      const bucket = classifyDispatchBucket(status)
      const rootKeys = projection.display.roots(worktree.id)
      const leadRow = rootKeys.length > 0 ? projection.row(rootKeys[0]!) : undefined
      const projectName = resolveBotDispatchProjectName(worktree, repoById)
      const title = dispatchEntryTitle(
        leadRow?.entry,
        worktree.displayName?.trim() || worktree.branch?.trim() || projectName || worktree.id
      )
      const summary = dispatchEntrySummary(leadRow?.entry, bucket)
      const updatedAt =
        leadRow?.entry.stateStartedAt || leadRow?.startedAt || worktree.lastActivityAt || 0
      const sessionId = sessionIds[index] || null
      const startedAt = leadRow?.startedAt ?? leadRow?.entry.stateStartedAt ?? null

      return {
        id: `${worktree.hostId ?? 'local'}:${worktree.id}`,
        worktreeId: worktree.id,
        botId: bot.id,
        itemUid: findBotDispatchItemUid(worktree, botItems),
        title,
        projectName,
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
  }, [bot, effectiveWorktrees, statusById, projection, sessionIds, repoById, botItems])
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
