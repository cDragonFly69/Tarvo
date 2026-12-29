import { compactSessionActions } from '../../workspace-card/activity/compact-session-actions'
import { useProjectSessionOwner } from './ProjectSessionOwner'
import type { RenderRow } from '../listing/render-row'
import React, { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useStore } from 'zustand'
import { useAppStateView } from '@/store/retained-views/app-state-view'
import { useAppStore } from '@/store/index'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { useWorktreeBot } from '@/components/bots/use-worktree-bot'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { agentAttentionTurnAt } from '@/attention/agent-attention-acknowledgement'
import { opensClaudeParentConversation } from '@/lib/agent-session/navigation/claude-agent-row-view'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { useBotListedWorktreeIdentities } from '@/components/bots/use-bot-listed-worktree-identities'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { useWorktreeAgentActivation } from '../../workspace-card/activity/use-worktree-agent-activation'
import { useFocusedAgentPaneKey } from '../../workspace-card/activity/focused-agent-row-highlight'
import {
  CompactAgentRow,
  getCompactAgentTimestamp
} from '../../workspace-card/activity/worktree-card-compact-agent-row'
import type { CompactAgentSessionMeta } from '../../workspace-card/activity/CompactAgentRowQuickActions'
import {
  buildProjectFlatSessionsProjection,
  DEFAULT_PROJECT_SESSIONS_LIMIT,
  flattenProjectItemRows,
  type FlattenedSidebarRow,
  type ProjectFlatSessionInput,
  type ProjectSessionsRow
} from '../listing/project-sessions-projection'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { WorktreeGroupBy } from '../../../../../../shared/sidebar-list/row-types'
import WorktreeContextMenu from '../../workspace-actions/context-menu/WorktreeContextMenu'

export function useFlattenedViewportRows(
  rows: readonly HostSectionRow[],
  groupBy: WorktreeGroupBy
): FlattenedSidebarRow[] {
  const inlineAgentsEnabled = useAppStore(
    (s) =>
      s.worktreeCardProperties.includes('inline-agents') &&
      s.settings?.compactWorktreeCards !== true
  )
  return useMemo(
    () => flattenProjectItemRows({ rows, enabled: groupBy === 'repo' && inlineAgentsEnabled }),
    [rows, groupBy, inlineAgentsEnabled]
  )
}

function useProjectWorktreeRootSessions(
  worktrees: readonly Worktree[]
): ReadonlyMap<string, readonly DashboardAgentRow[]> {
  const store = useAppStateView()
  const projection = useStore(store, (state) => state.agentStatusByPaneKey.projection)
  const worktreeIds = useMemo(() => worktrees.map((w) => w.id), [worktrees])

  const subscribe = useCallback(
    (listener: () => void) => {
      if (worktreeIds.length === 0) {
        return () => {}
      }
      const unsubscribers = worktreeIds.map((id) => projection.subscribe(`roots\0${id}`, listener))
      return () => {
        for (const unsubscribe of unsubscribers) {
          unsubscribe()
        }
      }
    },
    [projection, worktreeIds]
  )

  // Cache snapshot by root-key signature so useSyncExternalStore gets a referentially stable value.
  const cacheRef = useRef<{
    signature: string
    map: ReadonlyMap<string, readonly DashboardAgentRow[]>
  }>({ signature: '', map: new Map() })

  const getSnapshot = useCallback((): ReadonlyMap<string, readonly DashboardAgentRow[]> => {
    const parts: string[] = []
    const next = new Map<string, readonly DashboardAgentRow[]>()
    for (const id of worktreeIds) {
      const keys = projection.display.roots(id)
      const rows: DashboardAgentRow[] = []
      for (const key of keys) {
        const row = projection.row(key)
        if (row) {
          rows.push(row)
          parts.push(
            `${id}:${key}:${row.state}:${row.startedAt}:${row.entry.stateStartedAt}:${row.entry.prompt ?? ''}`
          )
        }
      }
      if (rows.length > 0) {
        next.set(id, rows)
      }
    }
    const signature = parts.join('|')
    if (signature === cacheRef.current.signature) {
      return cacheRef.current.map
    }
    cacheRef.current = { signature, map: next }
    return next
  }, [projection, worktreeIds])

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const ProjectFlatSessionItem = React.memo(function ProjectFlatSessionItem({
  item,
  now,
  groupedOwner,
  repo,
  workspaceRow
}: {
  repo: Repo
  workspaceRow: boolean
  groupedOwner: boolean
  item: ProjectFlatSessionInput<DashboardAgentRow>
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const { worktree, session, paneKey, isBotOwned, isBotHistory } = item
  const botsEnabled = useBotsEnabled()
  const bot = useWorktreeBot(worktree, botsEnabled && !groupedOwner)
  const onActivate = useWorktreeAgentActivation(worktree.id, worktree.hostId)
  const focusedPaneKey = useFocusedAgentPaneKey(worktree.id)
  const acknowledgedAt = useAppStore((s) => s.acknowledgedAgentsByPaneKey[paneKey] ?? 0)
  const activePaneKey = session.activationPaneKey ?? paneKey

  const sessionMeta = useMemo<CompactAgentSessionMeta>(
    () => ({
      branchSubtitle: null,
      workspaceTitle: worktree.displayName || worktree.branch || worktree.id,
      bot,
      // Flat project sessions are per-tab/pane rows, never highlight every sibling via worktree selection.
      isActiveWorktree: false,
      isChildWorktree: false,
      ...compactSessionActions(worktree, repo, workspaceRow)
    }),
    [worktree, bot, repo, workspaceRow]
  )

  return (
    <WorktreeContextMenu worktree={worktree}>
      <div
        data-project-flat-session-row={paneKey}
        data-worktree-id={worktree.id}
        data-bot-owned={isBotOwned ? 'true' : undefined}
        data-bot-history={isBotHistory ? 'true' : undefined}
        className="group/flat-session relative min-w-0"
      >
        <CompactAgentRow
          agent={session}
          showModel={false}
          now={now}
          sessionList
          sessionMeta={sessionMeta}
          isUnvisited={
            session.rowSource === 'live' && acknowledgedAt < agentAttentionTurnAt(session.entry)
          }
          onActivate={onActivate}
          isFocusedPane={paneKey === focusedPaneKey || activePaneKey === focusedPaneKey}
          parentConversationDescription={
            opensClaudeParentConversation(session)
              ? t('auto.lib.claudeAgentRowView.openParentConversation', 'Open parent conversation')
              : undefined
          }
        />
        {isBotHistory ? (
          <span
            data-bot-history-badge=""
            className="pointer-events-none group-hover/flat-session:hidden group-focus-within/flat-session:hidden group-has-[[data-quick-actions-open]]/flat-session:hidden absolute right-2 top-1/2 -translate-y-1/2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
          >
            {t('sidebar.sessions.botHistoryBadge', 'Bot history')}
          </span>
        ) : null}
      </div>
    </WorktreeContextMenu>
  )
})

/**
 * Single continuous flat session container for a project (`groupBy === 'repo'`).
 * Eliminates all per-worktree wrapper divs, empty worktree placeholders, and stacked virtual row margins.
 */
export const ProjectFlatSessionList = React.memo(function ProjectFlatSessionList({
  row,
  header
}: {
  header?: RenderRow
  row: ProjectSessionsRow & { repo: Repo }
}): React.JSX.Element | null {
  const t = useTranslate()
  const owner = useProjectSessionOwner(
    header?.type === 'header' && header.key === row.sectionKey ? row : undefined
  )
  const now = useNow(30_000)
  const botsEnabled = useBotsEnabled()
  const liveBots = useBots(botsEnabled)
  const botHomeChildIdentities = useBotListedWorktreeIdentities()
  const sessionsByWorktreeId = useProjectWorktreeRootSessions(row.worktrees)
  const [expanded, setExpanded] = useState(false)

  const projection = useMemo(
    () =>
      buildProjectFlatSessionsProjection<DashboardAgentRow>({
        worktrees: row.worktrees,
        liveBots,
        botHomeChildIdentities,
        expanded,
        limit: DEFAULT_PROJECT_SESSIONS_LIMIT,
        getSessionsForWorktree: (worktree) => {
          const rows = sessionsByWorktreeId.get(worktree.id) ?? []
          return rows.map((agentRow) => ({
            paneKey: agentRow.paneKey,
            session: agentRow,
            activityAt: getCompactAgentTimestamp(agentRow) ?? worktree.lastActivityAt ?? 0,
            isPinned: Boolean(worktree.isPinned)
          }))
        }
      }),
    [row.worktrees, liveBots, botHomeChildIdentities, sessionsByWorktreeId, expanded]
  )

  if (projection.totalCount === 0) {
    return null
  }

  return (
    <div
      data-project-flat-sessions={row.sectionKey}
      role="group"
      aria-label={row.repo.displayName || row.repo.path}
      className="flex min-w-0 flex-col gap-0.5 pl-2 pr-1.5 pb-1"
    >
      {projection.visibleSessions.map((item) => (
        <ProjectFlatSessionItem
          repo={row.repo}
          workspaceRow={
            !item.isBotHistory && sessionsByWorktreeId.get(item.worktree.id)?.length === 1
          }
          groupedOwner={!!owner}
          key={item.paneKey}
          item={item}
          now={now}
        />
      ))}
      {projection.hasMore ? (
        <button
          type="button"
          data-project-sessions-expand={row.sectionKey}
          onClick={() => setExpanded(true)}
          className="mt-0.5 flex h-6 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground"
        >
          <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
          <span>
            {t('sidebar.sessions.showMore', 'Show more (+{{count}})', {
              count: projection.hiddenCount
            })}
          </span>
        </button>
      ) : expanded && projection.totalCount > DEFAULT_PROJECT_SESSIONS_LIMIT ? (
        <button
          type="button"
          data-project-sessions-collapse={row.sectionKey}
          onClick={() => setExpanded(false)}
          className="mt-0.5 flex h-6 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground"
        >
          <ChevronUp className="size-3 shrink-0" aria-hidden="true" />
          <span>{t('sidebar.sessions.showLess', 'Show less')}</span>
        </button>
      ) : null}
    </div>
  )
})
