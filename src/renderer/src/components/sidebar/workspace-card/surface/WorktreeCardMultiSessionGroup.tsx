import React, { useMemo } from 'react'
import { ChevronDown, Folder, GitBranch } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'

import { cn } from '@/lib/class-names'
import { useNow } from '@/lib/window-activity/use-now'
import { formatShortTimeAgo } from '@/lib/time-format/short-time-ago'
import { resolveRowProgramStatus } from '@/lib/program-status/agent-row-presentation'
import { useAppStore } from '@/store'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import { selectAgentRowsUnread } from '../activity/worktree-card-agent-ack-inputs'
import { CompactAgentStatusPill } from '../activity/CompactAgentBrandAvatar'
import {
  CompactAgentRowHoverSlot,
  type CompactAgentSessionMeta
} from '../activity/CompactAgentRowQuickActions'
import { selectRolledUpCompactAgentStatus } from '../activity/compact-agent-status-presentation'
import { useWorktreeAgentExpansionState } from '../activity/worktree-card-agents-expansion-state'
import { CompactAgentExpansion } from '../activity/worktree-card-compact-agents'
import WorktreeCardAgents from '../activity/WorktreeCardAgents'
import type { WorktreeCardController } from '../controller/use-worktree-card-controller'
import { shouldBeginWorktreeRename } from '../controller/worktree-card-model'
import { WorktreeTitleInlineRename } from '../identity/WorktreeTitleInlineRename'

const stopPropagation = (event: React.SyntheticEvent) => {
  event.stopPropagation()
}

export function WorktreeCardMultiSessionGroup({
  card,
  rootCount,
  groupMeta
}: {
  card: WorktreeCardController
  rootCount: number
  groupMeta?: CompactAgentSessionMeta
}): React.JSX.Element {
  const { worktree, affiliateListMode, isActiveSurface } = card
  const isFolderWorktree = worktree.id.startsWith('folder:')
  const now = useNow(30_000)
  const { progressiveGroupExpanded, toggleProgressiveGroup } = useWorktreeAgentExpansionState(
    worktree.id,
    worktree.hostId
  )
  const agents = card.inlineAgentRows
  const unreadFlags = useAppStore(useShallow((s) => selectAgentRowsUnread(s, agents)))
  const rolledUp = useMemo(
    () =>
      selectRolledUpCompactAgentStatus(
        agents.map((agent, index) => {
          const { dotStateOverride } = resolveRowProgramStatus(agent)
          return {
            state: dotStateOverride ?? agentRowDisplayDotState(agent),
            unread: unreadFlags[index] ?? false
          }
        })
      ),
    [agents, unreadFlags]
  )
  const shortTime =
    worktree.lastActivityAt > 0 ? formatShortTimeAgo(worktree.lastActivityAt, now) : null
  const headerHighlighted = isActiveSurface && !progressiveGroupExpanded
  const restingSlot = progressiveGroupExpanded ? (
    shortTime ? (
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground/65">{shortTime}</span>
    ) : null
  ) : (
    <CompactAgentStatusPill
      state={rolledUp.state}
      unread={rolledUp.unread}
      shortTime={shortTime}
      highlighted={headerHighlighted}
    />
  )

  if (worktree.isMainWorktree || isFolderWorktree) {
    return (
      <div data-worktree-multi-session-group="" className="flex min-w-0 flex-col space-y-0.5">
        <WorktreeCardAgents
          worktreeId={worktree.id}
          executionHostId={worktree.hostId}
          sessionList
        />
      </div>
    )
  }

  return (
    <div data-worktree-multi-session-group="" className="flex min-w-0 flex-col">
      <div
        data-multi-session-header=""
        className={cn(
          'group/compact-agent-row flex min-h-7 min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-[13px] leading-5 transition-colors',
          headerHighlighted
            ? 'bg-worktree-sidebar-accent text-foreground'
            : 'text-foreground/85 hover:bg-worktree-sidebar-accent/55'
        )}
      >
        <button
          type="button"
          draggable={false}
          aria-expanded={progressiveGroupExpanded}
          onClick={(event) => {
            event.stopPropagation()
            toggleProgressiveGroup()
          }}
          onMouseDown={stopPropagation}
          onPointerDown={stopPropagation}
          className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground/75 transition-colors hover:bg-worktree-sidebar-accent hover:text-foreground"
        >
          <ChevronDown
            className={cn(
              'size-3.5 transition-transform duration-150',
              !progressiveGroupExpanded && '-rotate-90'
            )}
            aria-hidden="true"
          />
        </button>
        {isFolderWorktree ? (
          <Folder className="size-3.5 shrink-0 text-muted-foreground/75" aria-hidden="true" />
        ) : (
          <GitBranch className="size-3.5 shrink-0 text-muted-foreground/75" aria-hidden="true" />
        )}
        <WorktreeTitleInlineRename
          displayName={card.visibleCardTitle}
          disabled={card.isDeleting || affiliateListMode}
          showUnreadEmphasis={!progressiveGroupExpanded && Boolean(rolledUp.unread)}
          className="text-[13px] leading-5 font-medium"
          editingClassName="flex-1"
          onEditingChange={affiliateListMode ? undefined : card.setTitleRenaming}
          onRename={card.handleRenameTitle}
          beginEditing={
            !affiliateListMode &&
            shouldBeginWorktreeRename(card.renamingWorktreeId, worktree.id, card.renameRowKey)
          }
          onBeginEditingConsumed={
            affiliateListMode ? undefined : () => card.setRenamingWorktreeId(null)
          }
        />
        <span
          data-multi-session-count=""
          className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60"
        >
          {rootCount}
        </span>
        <span className="ml-auto inline-flex shrink-0 items-center">
          {groupMeta ? (
            <CompactAgentRowHoverSlot meta={groupMeta} restingSlot={restingSlot} />
          ) : (
            restingSlot
          )}
        </span>
      </div>
      <CompactAgentExpansion expanded={progressiveGroupExpanded}>
        <div
          data-multi-session-children=""
          className="ml-3.5 space-y-0.5 border-l border-worktree-sidebar-border/65 pl-2"
        >
          <WorktreeCardAgents
            worktreeId={worktree.id}
            executionHostId={worktree.hostId}
            sessionList
          />
        </div>
      </CompactAgentExpansion>
    </div>
  )
}
