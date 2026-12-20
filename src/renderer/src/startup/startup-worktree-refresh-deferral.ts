import {
  selectWorktreesByRepo,
  selectDetectedWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import { collectPersistedWorktreeIdsForSessionHydration } from '../../../shared/worktree/catalog/degraded-repo-worktree-validity'

export type StartupWorktreeValidityState = {
  repos: readonly { id: string }[]
  worktreesByRepo: Readonly<Record<string, readonly { id: string }[]>>
  detectedWorktreesByRepo?: Readonly<Record<string, { authoritative?: boolean } | undefined>>
}

/** True when session hydration keeps every persisted workspace without the awaited git worktree refresh. */
export function canHydrateSessionBeforeWorktreeRefresh(
  session: WorkspaceSessionState,
  state: StartupWorktreeValidityState
): boolean {
  if (!session.activeWorktreeId) {
    return false
  }
  const repoIds = new Set(state.repos.map((repo) => repo.id))
  const worktrees = selectWorktreesByRepo(state)
  const detected = selectDetectedWorktreesByRepo(state)
  const loadedWorktreeIds = new Set(
    Object.values(worktrees).flatMap((worktrees) => worktrees.map((wt) => wt.id))
  )
  const persistedWorktreeIds = collectPersistedWorktreeIdsForSessionHydration(session)
  if (
    !loadedWorktreeIds.has(session.activeWorktreeId) &&
    !persistedWorktreeIds.has(session.activeWorktreeId)
  ) {
    return false
  }
  for (const worktreeId of persistedWorktreeIds) {
    if (loadedWorktreeIds.has(worktreeId) || parseWorkspaceKey(worktreeId)?.type === 'folder') {
      continue
    }
    const repoId = getRepoIdFromWorktreeId(worktreeId)
    if (!repoIds.has(repoId)) {
      continue
    }
    const loadedWorktrees = worktrees[repoId] ?? []
    const authority = detected?.[repoId]?.authoritative
    // Once a scan is authoritative, an absent persisted id could be a deleted worktree; wait for refresh.
    if ((loadedWorktrees.length > 0 && authority !== false) || authority === true) {
      return false
    }
  }
  return true
}
