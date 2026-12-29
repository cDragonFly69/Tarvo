import React from 'react'
import WorktreeCardAgents from '../activity/WorktreeCardAgents'
import type { CompactAgentSessionMeta } from '../activity/CompactAgentRowQuickActions'
import type { WorktreeCardController } from '../controller/use-worktree-card-controller'

/**
 * Flattened 2-level project session list: renders sessions directly under the project
 * without inserting an intermediate collapsible branch folder row.
 */
export function WorktreeCardMultiSessionGroup({
  card,
  groupMeta
}: {
  card: WorktreeCardController
  groupMeta?: CompactAgentSessionMeta
}): React.JSX.Element {
  const { worktree } = card
  return (
    <div data-worktree-multi-session-group="" className="flex min-w-0 flex-col space-y-0.5">
      <WorktreeCardAgents
        worktreeId={worktree.id}
        executionHostId={worktree.hostId}
        sessionMeta={groupMeta}
        sessionList
      />
    </div>
  )
}
