import type { Store } from '../../persistence/loading-store/store'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot
} from '../../../shared/file-access/cross-platform-path'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'
import {
  hostWorktreeTargetForRepo,
  readWorktreeMetaForRepo
} from '../../persistence/host-qualified-worktree-meta'
import { awaitWindowsHostGitEnvironmentReady } from '../../git/command-runner/host-routing/windows-host-git-environment'
import { inspectGitRepoForRegistrationAsync } from '../../git/repositories/discovery/repo-detection'
import { getRepoName } from '../../git/repositories/repository-name'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import { findProjectAtSameRealPath } from '../../workspaces/catalog/project-realpath-identity'
import { matchLinkedWorktreeMainCheckout } from '../../workspaces/catalog/linked-worktree-main-checkout'
import { detectRepoLocalMetadata } from '../../repository-icons/repo-icon-autodetect'
import { prepareLocalWorktreeRootForRepo } from '../../workspaces/creation/worktree-root-preparation'
import { describeWslUncAccessDenied } from '../../wsl/filesystem/wsl-unc-access-denied'
import { createLocalProjectRecord } from '../../workspaces/catalog/local-project-record'

export function restoreLocalProject(
  store: Pick<Store, 'updateRepo' | 'getWorktreeMetaForHost' | 'setWorktreeMeta'>,
  repo: Repo
): { repo: Repo; alreadyExisted: boolean } | { error: string } {
  const hidden = repo.hiddenAt !== undefined
  const visible = hidden ? store.updateRepo(repo, { hiddenAt: undefined }) : repo
  if (!visible) {
    return { error: 'The project was removed while it was being opened. Try again.' }
  }
  const id = getRepoMainWorktreeId(visible)
  const meta = readWorktreeMetaForRepo(store, id, visible)
  // A removed checkout needs its branch restored separately. Only lift a metadata-only archive.
  const archived = meta?.isArchived && !meta.archivedCheckout
  if (archived) {
    store.setWorktreeMeta(hostWorktreeTargetForRepo(id, visible), { isArchived: false })
  }
  return { repo: visible, alreadyExisted: !hidden && !archived }
}

export async function addLocalRepoFromPath(
  store: Pick<Store, 'getRepos' | 'addRepo' | 'getSettings'> & Partial<Pick<Store, 'getProjects'>>,
  path: string,
  kind: 'git' | 'folder' | 'auto' = 'git',
  displayName?: string,
  source: 'project' | 'host-setup' = 'project'
): Promise<{ repo: Repo; alreadyExisted: boolean } | { error: string }> {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) {
    return { error: 'Project path must be an absolute directory path.' }
  }
  if (!['git', 'folder', 'auto'].includes(kind)) {
    return { error: 'Invalid project kind.' }
  }
  if (kind === 'auto' && !(await stat(path)).isDirectory()) {
    return { error: `Not a directory: ${path}` }
  }
  if (kind !== 'folder') {
    await awaitWindowsHostGitEnvironmentReady({ cwd: path })
  }
  const gitInfo = kind !== 'folder' ? await inspectGitRepoForRegistrationAsync(path) : null
  if (kind !== 'auto' && gitInfo && !gitInfo.isRepo) {
    return {
      error:
        (await describeWslUncAccessDenied(path, store.getSettings())) ??
        `Not a valid git repository: ${path}`
    }
  }

  const localRepos = (): Repo[] =>
    store.getRepos().filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
  const atPath = (key: string): Repo | undefined =>
    localRepos().find((repo) => normalizeRuntimePathForComparison(repo.path) === key)
  const pathKey = normalizeRuntimePathForComparison(path)
  const existing = atPath(pathKey)
  if (existing) {
    return { repo: existing, alreadyExisted: true }
  }

  const root = gitInfo?.rootPath ?? path
  const rootKey = normalizeRuntimePathForComparison(root)
  const isMainCheckout = matchLinkedWorktreeMainCheckout(gitInfo)
  const checkout =
    atPath(rootKey) ??
    (await findProjectAtSameRealPath(localRepos(), root)) ??
    localRepos().find(isMainCheckout)
  let resolvedPath = root
  if (source === 'project' && gitInfo?.isRepo && rootKey !== pathKey) {
    // Git reports an ancestor even for a shortcut to a subfolder. A root alias is still the same checkout.
    const [realRoot, realSelection] = await Promise.all([realpath(root), realpath(path)])
    if (relativePathInsideRoot(realRoot, realSelection)) {
      const selected = await findProjectAtSameRealPath(localRepos(), path)
      if (selected) {
        return { repo: selected, alreadyExisted: true }
      }
      if (checkout) {
        resolvedPath = path
      }
    }
  }
  if (checkout && resolvedPath === root) {
    return { repo: checkout, alreadyExisted: true }
  }

  const repoKind = gitInfo?.isRepo && resolvedPath === root ? 'git' : 'folder'
  const detected = await detectRepoLocalMetadata({
    repoPath: resolvedPath,
    kind: repoKind,
    executionHostId: LOCAL_EXECUTION_HOST_ID
  })
  // Another registration can finish while icon discovery is pending.
  const raceWinner =
    atPath(pathKey) ??
    (repoKind === 'git' && (atPath(rootKey) ?? localRepos().find(isMainCheckout)))
  if (raceWinner) {
    return { repo: raceWinner, alreadyExisted: true }
  }
  const repo = createLocalProjectRecord({
    path: resolvedPath,
    displayName: displayName?.trim() || getRepoName(resolvedPath),
    kind: repoKind,
    detected
  })

  store.addRepo(repo)
  await prepareLocalWorktreeRootForRepo(store, repo)
  return { repo, alreadyExisted: false }
}
