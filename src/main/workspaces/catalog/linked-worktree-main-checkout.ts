import type { Repo } from '../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import type { GitRepoRegistrationInfo } from '../../git/repositories/discovery/repo-detection'
import { findProjectAtSameRealPath } from './project-realpath-identity'

/** Linked worktrees report their own toplevel; match their main checkout's project to avoid duplicate host setups. */
export async function findLinkedWorktreeMainCheckout(
  repos: readonly Repo[],
  gitInfo: Pick<GitRepoRegistrationInfo, 'mainRepoPath'> | null
): Promise<Repo | null> {
  if (!gitInfo?.mainRepoPath) {
    return null
  }
  const mainCheckoutKey = normalizeRuntimePathForComparison(gitInfo.mainRepoPath)
  // Only Git checkouts share project identity with their worktrees; folder records do not deduplicate them.
  const checkouts = repos.filter((repo) => !isFolderRepo(repo))
  return (
    checkouts.find((repo) => normalizeRuntimePathForComparison(repo.path) === mainCheckoutKey) ??
    findProjectAtSameRealPath(checkouts, gitInfo.mainRepoPath)
  )
}
