import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { runWorktreeDelete } from '../../workspace-actions/deletion/delete-worktree-flow'
import { deleteFolderWorkspaceUnlessUnsaved } from '../../workspace-actions/deletion/folder-workspace-delete'
import { closeWorktreeAgentTab } from './close-worktree-agent-tab'
import { useAppStore } from '@/store/index'
import { openDraftAgentSession } from '@/lib/workspace/creation/draft-agent-session-flow'
import { canCreateChildWorktree } from '../../workspace-actions/context-menu/worktree-context-menu-policy'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { CompactAgentSessionMeta } from './CompactAgentRowQuickActions'
export function compactSessionActions(
  worktree: Worktree,
  repo: Repo | null | undefined,
  workspaceRow: boolean
): CompactAgentSessionMeta {
  const scope = parseWorkspaceKey(worktree.id)
  const canBranch = canCreateChildWorktree({
    repo,
    worktree,
    folderWorkspaceId: scope?.type === 'folder' ? scope.folderWorkspaceId : null
  })
  return {
    onCloseSession: !workspaceRow
      ? (tabId, paneKey) => closeWorktreeAgentTab(worktree, tabId, paneKey)
      : undefined,
    onRemoveWorkspace: workspaceRow
      ? (tabId, paneKey) => {
          if (scope?.type === 'folder') {
            void deleteFolderWorkspaceUnlessUnsaved(
              useAppStore.getState,
              scope.folderWorkspaceId,
              worktree.hostId
            )
            return
          }
          runWorktreeDelete(worktree.id, {
            expectedHostId: worktree.hostId,
            expectedInstanceId: worktree.instanceId,
            forceConfirm: true,
            ...(tabId && paneKey ? { sessionToClose: { tabId, paneKey } } : {})
          })
        }
      : undefined,
    isPinned: Boolean(worktree.isPinned),
    onTogglePin: () =>
      useAppStore
        .getState()
        .setWorktreesPinnedAndReveal(
          [{ id: worktree.id, hostId: worktree.hostId }],
          !worktree.isPinned
        ),
    onJoinCollaborator: repo
      ? () =>
          openDraftAgentSession({
            repo,
            trigger: 'workspace-collaborator',
            initialCodeMode: 'join-workspace',
            initialTargetWorktreeId: worktree.id
          })
      : undefined,
    onCreateChildWorktree:
      canBranch && repo
        ? () =>
            openDraftAgentSession({
              repo,
              trigger: 'workspace-child-branch',
              initialCodeMode: 'new-child-workspace',
              initialParentWorktreeId: worktree.id
            })
        : undefined
  }
}
