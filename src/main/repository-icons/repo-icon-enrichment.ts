import type { Repo } from '../../shared/repository/repo-types'
import type { RepoHostTarget } from '../../shared/repository/repo-host-identity'
import {
  getRepoSshConnectionId,
  LOCAL_EXECUTION_HOST_ID
} from '../../shared/execution-host/execution-host'
import { getStoredRepoExecutionHostId } from '../workspaces/execution-host/repo-execution-host'
import { wslDistroForPath } from '../wsl/filesystem/wsl-unc-access-gate'
import { resolveFilesystemRouteForHost } from '../providers/execution-host-provider-dispatch'
import { detectRepoFileIcon } from './repo-icon-file-detection'

type RepoIconStore = {
  getRepos(): Repo[]
  updateRepo(target: RepoHostTarget, updates: Pick<Partial<Repo>, 'repoIcon'>): Repo | null
}

// One look per project and launch: a project without an icon file must not be re-read on every list call.
const lookedAtPaths = new Set<string>()

// `null` is a user's explicit "no icon"; only a never-set icon may be filled in.
function needsIcon(repo: Repo): boolean {
  return (
    repo.repoIcon === undefined &&
    getStoredRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID &&
    !getRepoSshConnectionId(repo) &&
    // Reading a WSL path would boot a stopped distro.
    wslDistroForPath(repo.path) === null &&
    !lookedAtPaths.has(repo.path)
  )
}

/** Projects added before icon files were recognised pick up their own logo in the background. */
export async function enrichMissingRepoIcons(
  store: RepoIconStore,
  onChanged: () => void
): Promise<void> {
  const candidates = store.getRepos().filter(needsIcon)
  candidates.forEach((repo) => lookedAtPaths.add(repo.path))
  let changed = false
  for (const repo of candidates) {
    try {
      const icon = await detectRepoFileIcon(
        repo.path,
        resolveFilesystemRouteForHost(LOCAL_EXECUTION_HOST_ID)
      )
      const current = store.getRepos().find((entry) => entry.id === repo.id)
      if (icon && current?.path === repo.path && current.repoIcon === undefined) {
        changed = store.updateRepo(repo, { repoIcon: icon }) !== null || changed
      }
    } catch (error) {
      console.error('[repo-icon] Failed to look for a project icon:', error)
    }
  }
  if (changed) {
    onChanged()
  }
}
