import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { agentAttentionTurnAt } from '@/attention/agent-attention-acknowledgement'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { SessionStatusMark } from '../../workspace-card/activity/SessionStatusMark'
import { selectRolledUpCompactAgentStatus } from '../../workspace-card/activity/compact-agent-status-presentation'
import { useProjectWorktreeRootSessions } from './use-project-root-sessions'

const NO_WORKTREES: readonly Worktree[] = []

/** A folded project still says what is most urgent inside it. */
export function CollapsedProjectStatus({ repoId }: { repoId: string }): React.JSX.Element | null {
  const worktrees = useAppStore((s) => selectWorktreesByRepo(s)[repoId] ?? NO_WORKTREES)
  const sessions = useProjectWorktreeRootSessions(worktrees)
  const rows = [...sessions.values()].flat()
  const unreadPanes = useAppStore(
    useShallow((s) =>
      rows.flatMap((row) =>
        row.rowSource === 'live' &&
        (s.acknowledgedAgentsByPaneKey[row.paneKey] ?? 0) < agentAttentionTurnAt(row.entry)
          ? [row.paneKey]
          : []
      )
    )
  )
  const samples = rows.map((row) => ({
    state: agentRowDisplayDotState(row),
    unread: unreadPanes.includes(row.paneKey)
  }))
  if (samples.length === 0) {
    return null
  }
  const { state, unread } = selectRolledUpCompactAgentStatus(samples)
  // Stops and stale reports inside are history, not news about the project.
  return state === 'interrupted' || state === 'unverifiable' || state === 'unconfirmed' ? null : (
    <SessionStatusMark state={state} unread={unread} />
  )
}
