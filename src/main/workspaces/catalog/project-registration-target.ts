import { realpath } from 'node:fs/promises'
import type { Repo, RepoKind } from '../../../shared/repository/repo-types'
import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot
} from '../../../shared/file-access/cross-platform-path'
import type { GitRepoRegistrationInfo } from '../../git/repositories/discovery/repo-detection'
import { findProjectAtSameRealPath } from './project-realpath-identity'
import { matchLinkedWorktreeMainCheckout } from './linked-worktree-main-checkout'

export type ProjectAddSource = 'project' | 'host-setup'

export type ProjectRegistrationTarget = { existing: Repo } | { path: string; kind: RepoKind }

/** Resolve the project row a path selects: an existing row, or the checkout/folder to register. */
export async function resolveProjectRegistrationTarget(input: {
  getRepos: () => readonly Repo[]
  path: string
  gitInfo: Pick<GitRepoRegistrationInfo, 'isRepo' | 'rootPath' | 'mainRepoPath'> | null
  source: ProjectAddSource
}): Promise<ProjectRegistrationTarget> {
  const { getRepos, path, gitInfo, source } = input
  const pathKey = normalizeRuntimePathForComparison(path)
  const existing = getRepos().find(
    (repo) => normalizeRuntimePathForComparison(repo.path) === pathKey
  )
  if (existing) {
    return { existing }
  }

  const root = gitInfo?.rootPath ?? path
  const rootKey = normalizeRuntimePathForComparison(root)
  const isMainCheckout = matchLinkedWorktreeMainCheckout(gitInfo)
  const checkout =
    getRepos().find((repo) => normalizeRuntimePathForComparison(repo.path) === rootKey) ??
    (await findProjectAtSameRealPath(getRepos(), root)) ??
    getRepos().find(isMainCheckout)
  let resolvedPath = root
  if (source === 'project' && gitInfo?.isRepo && rootKey !== pathKey) {
    // Git reports an ancestor even for a shortcut to a subfolder. A root alias is still the same checkout.
    const [realRoot, realSelection] = await Promise.all([realpath(root), realpath(path)])
    if (relativePathInsideRoot(realRoot, realSelection)) {
      const selected = await findProjectAtSameRealPath(getRepos(), path)
      if (selected) {
        return { existing: selected }
      }
      if (checkout) {
        resolvedPath = path
      }
    }
  }
  if (checkout && resolvedPath === root) {
    return { existing: checkout }
  }
  return {
    path: resolvedPath,
    kind: gitInfo?.isRepo && resolvedPath === root ? 'git' : 'folder'
  }
}
