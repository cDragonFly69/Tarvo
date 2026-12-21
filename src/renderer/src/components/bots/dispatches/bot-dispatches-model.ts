import { createContext, useContext, useMemo } from 'react'
import { useNow } from '@/lib/window-activity/use-now'
import {
  botItemGroupOf,
  botItemStaleDays,
  botItemsByDispatch
} from '../../../../../shared/bots/bot-item-groups'
import type { BotActivity, BotWorkerRow } from '../../../../../shared/bots/bot-activity-model'
import { useBotActivity } from '../use-bot-activity'
import { useAppStore } from '@/store'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import { useBotWorkerWorkspaceStatuses, useBotWorkerWorkspaces } from '../use-bot-worker-statuses'
import { useBotItems } from '../items/use-bot-items'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { WorktreeStatus } from '../../../../../shared/worktree/row-display/worktree-status-rollup'
import {
  botDispatchSessionId,
  findBotDispatchItemUid,
  resolveBotDispatchProjectName
} from './bot-dispatch-attribution'
import { dispatchEntrySummary, dispatchEntryTitle } from './bot-dispatch-copy'
import type { WorkerHandover } from '../../../../../shared/workers/worker-handover'

export type BotDispatchBucket = 'running' | 'needs-you' | 'completed'

export type BotDispatchEntry = {
  id: string
  worktreeId: string | null
  worker?: BotWorkerRow
  dispatchId?: string
  itemNeedsOwner?: boolean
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
  /** Set when this worker was superseded and handed over to another worker. */
  handover?: WorkerHandover | null
}

export type GroupedBotDispatches = {
  running: readonly BotDispatchEntry[]
  needsYou: readonly BotDispatchEntry[]
  completed: readonly BotDispatchEntry[]
  active: readonly BotDispatchEntry[]
  activeCount: number
  totalCount: number
}

export function classifyDispatchBucket(
  status: WorktreeStatus | 'idle' | undefined
): BotDispatchBucket {
  if (status === 'permission' || status === 'unconfirmed') {
    return 'needs-you'
  }
  if (status === 'working' || status === 'monitoring') {
    return 'running'
  }
  return 'completed'
}

export function workerBucket(
  status: BotDispatchEntry['status'],
  worker: BotWorkerRow | undefined,
  itemNeedsOwner: boolean
): BotDispatchBucket {
  const state = worker?.worker?.state
  if (
    worker?.worker?.handover ||
    worker?.worker?.liveness === 'exited' ||
    (state && state !== 'working')
  ) {
    return 'completed'
  }
  if (
    worker?.dot === 'permission' ||
    worker?.dot === 'waiting' ||
    worker?.dot === 'blocked' ||
    classifyDispatchBucket(status) === 'needs-you'
  ) {
    return 'needs-you'
  }
  const working =
    state === 'working' ||
    worker?.dot === 'working' ||
    worker?.dot === 'monitoring' ||
    classifyDispatchBucket(status) === 'running'
  if (!working) {
    return 'completed'
  }
  return itemNeedsOwner ? 'needs-you' : 'running'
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
    active: [...needsYou, ...running],
    activeCount: running.length,
    totalCount: sorted.length
  }
}

export function filterDispatches(
  grouped: GroupedBotDispatches,
  query: string
): GroupedBotDispatches {
  const text = query.trim().toLowerCase()
  if (!text) {
    return grouped
  }
  return groupBotDispatches(
    [...grouped.active, ...grouped.completed].filter((entry) =>
      [entry.title, entry.projectName, entry.agentType].some((value) =>
        value?.toLowerCase().includes(text)
      )
    )
  )
}

const EMPTY_ITEMS: readonly BotItem[] = []
export const BotDispatchContext = createContext<GroupedBotDispatches | null>(null)

export function usePageDispatches(): GroupedBotDispatches {
  const value = useContext(BotDispatchContext)
  if (!value) {
    throw new Error('MISSING_BOT_DISPATCH_CONTEXT')
  }
  return value
}

export function dispatchWorkers(activity: BotActivity): BotWorkerRow[] {
  return [...activity.workers, ...activity.inProgress, ...activity.completed].filter(
    (row): row is BotWorkerRow => row.kind === 'worker'
  )
}

export function useBotDispatches(bot: Bot): GroupedBotDispatches {
  const home = useAppStore((s) => selectFolderWorkspaceOnHost(s, bot.folderWorkspaceId, bot.hostId))
  const repos = useAppStore((s) => s.repos)
  const { childWorktrees } = useBotWorkerWorkspaces(home ?? null)
  const workspaceIds = useMemo(() => childWorktrees.map((w) => w.id), [childWorktrees])
  const statusById = useBotWorkerWorkspaceStatuses(workspaceIds)
  const projection = useAppStore((s) => s.agentStatusByPaneKey.projection)
  // Subscribe only to the child worktrees' dispatched chat sessions, as one stable string.
  const sessionIdsKey = useAppStore((s) =>
    childWorktrees
      .map((worktree) => botDispatchSessionId(s.unifiedTabsByWorktree, worktree.id) ?? '')
      .join('\u0000')
  )
  const sessionIds = useMemo(() => {
    const ids = sessionIdsKey ? sessionIdsKey.split('\u0000') : []
    return new Map(childWorktrees.map((worktree, index) => [worktree.id, ids[index] || null]))
  }, [childWorktrees, sessionIdsKey])
  const botItems = useBotItems(bot).read?.items ?? EMPTY_ITEMS
  const activity = useBotActivity(bot)
  const now = useNow(60_000)
  return useMemo(() => {
    const repoById = new Map(repos.map((r) => [r.id, r]))
    const items = botItemsByDispatch(botItems)
    const workers = dispatchWorkers(activity)
    const workspaces = new Map(childWorktrees.map((w) => [`${w.hostId ?? 'local'}:${w.id}`, w]))
    const seen = new Set<string>()
    const entries: BotDispatchEntry[] = []
    function add(worktree: Worktree | undefined, worker?: BotWorkerRow): void {
      const record = worker?.worker
      const rootKey = worktree && projection.display.roots(worktree.id)[0]
      const live = rootKey ? projection.row(rootKey) : undefined
      const dispatchId = worker?.dispatchId || live?.entry.orchestration?.dispatchId
      const worktreeId = worktree?.id ?? worker?.workspaceId ?? null
      const id = dispatchId || worker?.key || `${worktree?.hostId ?? 'local'}:${worktreeId}`
      if (seen.has(id)) {
        return
      }
      seen.add(id)
      const item = dispatchId ? items.get(dispatchId) : undefined
      const itemNeedsOwner =
        !!item && botItemGroupOf(item, botItemStaleDays(bot.itemsStale), now) === 'needs_you'
      const status = worktree ? (statusById.get(worktree.id) ?? 'idle') : 'idle'
      const handover = record?.handover ?? null
      const bucket = workerBucket(status, worker, itemNeedsOwner)
      const sessionId = worktreeId ? (sessionIds.get(worktreeId) ?? null) : null
      const startedAt =
        record?.startedAt ?? live?.startedAt ?? live?.entry.stateStartedAt ?? worker?.at ?? null
      const settledAt = record
        ? record.settledAt
        : bucket === 'completed'
          ? (live?.entry.turnEndedAt ?? null)
          : null
      entries.push({
        id,
        worktreeId,
        worker,
        dispatchId,
        itemNeedsOwner,
        botId: bot.id,
        itemUid: item?.uid ?? (worktree ? findBotDispatchItemUid(worktree, botItems) : null),
        title:
          worker?.title ||
          item?.title ||
          (live?.entry
            ? dispatchEntryTitle(
                live.entry,
                worktree?.displayName?.trim() || worktree?.branch?.trim() || id
              )
            : worktree?.displayName?.trim() || worktree?.branch || id),
        projectName: worktree ? resolveBotDispatchProjectName(worktree, repoById) : null,
        agentType: record?.agent ?? live?.agentType ?? null,
        status,
        bucket,
        summary:
          (itemNeedsOwner && item?.question?.gist) ||
          record?.progressNote?.trim() ||
          (live?.entry ? dispatchEntrySummary(live.entry, bucket) : record?.summary) ||
          null,
        updatedAt:
          record?.settledAt ??
          record?.progressUpdatedAt ??
          live?.entry.stateStartedAt ??
          worker?.at ??
          worktree?.lastActivityAt ??
          0,
        sessionId,
        model: record?.model ?? live?.entry.model ?? null,
        effort: record?.effort ?? null,
        routeProviderId: record?.routeProviderId ?? null,
        startedAt,
        settledAt,
        ...(handover ? { handover } : {})
      })
    }
    // One workspace can host several dispatches. Use exact host and dispatch identities, never titles.
    const linked = new Set<string>()
    for (const worker of workers) {
      const key = `${worker.hostId ?? bot.hostId}:${worker.workspaceId}`
      const workspace = workspaces.get(key)
      if (workspace) {
        linked.add(key)
      }
      if (workspace || worker.dispatchId) {
        add(workspace, worker)
      }
    }
    for (const [key, workspace] of workspaces) {
      if (!linked.has(key)) {
        add(workspace)
      }
    }
    return groupBotDispatches(entries)
  }, [activity, bot, botItems, childWorktrees, now, projection, repos, sessionIds, statusById])
}
