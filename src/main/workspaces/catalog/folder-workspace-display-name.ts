import type { Repo } from '../../../shared/repository/repo-types'
import type { WorktreeMeta } from '../../../shared/worktree/meta-types'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'
import { getRepoName } from '../../git/repositories/repository-name'

export function folderWorkspaceDisplayName(
  repo: Repo,
  id: string,
  meta: Partial<WorktreeMeta>
): string {
  // Older roots snapshot the disk basename even after the project has been renamed.
  if (
    !meta.displayNameIsPinned &&
    id === getRepoMainWorktreeId(repo) &&
    meta.displayName === getRepoName(repo.path)
  ) {
    return repo.displayName
  }
  return meta.displayName || repo.displayName
}
