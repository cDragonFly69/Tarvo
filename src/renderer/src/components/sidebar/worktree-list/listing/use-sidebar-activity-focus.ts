import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { WorktreeLineage } from '../../../../../../shared/worktree/lineage-types'
import {
  countUnreadBySectionKey,
  filterSectionRowsForActivityFocus,
  isWorktreeActive,
  isWorktreeUnread
} from './sidebar-activity-focus-filter'
import { useSidebarActivityFocusMode } from './sidebar-activity-focus-mode'

export function useSidebarActivityFocus(args: {
  visibleWorktrees: readonly Worktree[]
  sectionRows: HostSectionRow[]
  worktreeLineageById: Readonly<Record<string, WorktreeLineage | undefined>>
}) {
  const { visibleWorktrees, sectionRows } = args
  const { mode, setMode } = useSidebarActivityFocusMode()
  const agentProjection = useAppStore((s) => s.agentStatusByPaneKey.projection)
  const unreadAgentCompletionPanes = useAppStore((s) => s.unreadAgentCompletionPanes)

  const { unreadWorktreeIds, activeWorktreeIds } = useMemo(() => {
    const unreadIds = new Set<string>()
    const activeIds = new Set<string>()
    for (const worktree of visibleWorktrees) {
      const rootKeys = agentProjection.display.roots(worktree.id)
      const hasUnreadAgentCompletion = rootKeys.some(
        (paneKey) => unreadAgentCompletionPanes[paneKey] !== undefined
      )
      if (isWorktreeUnread({ worktree, hasUnreadAgentCompletion })) {
        unreadIds.add(worktree.id)
      }
      const agents = rootKeys.flatMap((paneKey) => {
        const row = agentProjection.row(paneKey)
        return row ? [{ state: agentRowDisplayDotState(row) }] : []
      })
      if (isWorktreeActive({ agents })) {
        activeIds.add(worktree.id)
      }
    }
    return { unreadWorktreeIds: unreadIds, activeWorktreeIds: activeIds }
  }, [visibleWorktrees, agentProjection, unreadAgentCompletionPanes])

  const unreadCountBySectionKey = useMemo(
    () => countUnreadBySectionKey(sectionRows, unreadWorktreeIds),
    [sectionRows, unreadWorktreeIds]
  )

  const displayedRows = useMemo(() => {
    if (mode === 'unread') {
      return filterSectionRowsForActivityFocus(sectionRows, unreadWorktreeIds)
    }
    if (mode === 'active') {
      return filterSectionRowsForActivityFocus(sectionRows, activeWorktreeIds)
    }
    return sectionRows
  }, [mode, sectionRows, unreadWorktreeIds, activeWorktreeIds])

  return {
    mode,
    setMode,
    unreadCount: unreadWorktreeIds.size,
    activeCount: activeWorktreeIds.size,
    unreadCountBySectionKey,
    displayedRows,
    isFocusEmpty: mode !== 'all' && displayedRows.length === 0
  }
}
