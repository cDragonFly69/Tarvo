import type { Store } from '../../persistence/loading-store/store'
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { Repo } from '../../../shared/repository/repo-types'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { awaitWindowsHostGitEnvironmentReady } from '../../git/command-runner/host-routing/windows-host-git-environment'
import { inspectGitRepoForRegistrationAsync } from '../../git/repositories/discovery/repo-detection'
import { getRepoName } from '../../git/repositories/repository-name'
import { detectRepoLocalMetadata } from '../../repository-icons/repo-icon-autodetect'
import { prepareLocalWorktreeRootForRepo } from '../../workspaces/creation/worktree-root-preparation'
import { describeWslUncAccessDenied } from '../../wsl/filesystem/wsl-unc-access-denied'
import { createLocalProjectRecord } from '../../workspaces/catalog/local-project-record'
import {
  resolveProjectRegistrationTarget,
  type ProjectAddSource
} from '../../workspaces/catalog/project-registration-target'

// One chain for all local adds so alias spellings cannot both pass the pre-insert check.
const localAddQueues = new Map<string, Promise<void>>()

export async function addLocalRepoFromPath(
  store: Pick<Store, 'getRepos' | 'addRepo' | 'getSettings'> & Partial<Pick<Store, 'getProjects'>>,
  path: string,
  kind: 'git' | 'folder' | 'auto' = 'git',
  displayName?: string,
  source: ProjectAddSource = 'project'
): Promise<{ repo: Repo; alreadyExisted: boolean; selectedPath?: string } | { error: string }> {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) {
    return { error: 'Project path must be an absolute directory path.' }
  }
  if (!['git', 'folder', 'auto'].includes(kind)) {
    return { error: 'Invalid project kind.' }
  }
  if (kind === 'auto' && !(await stat(path)).isDirectory()) {
    return { error: `Not a directory: ${path}` }
  }
  return runKeyedSerializedOperation(localAddQueues, 'local', async () => {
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
    // Code mode needs the selected checkout, which may be a linked worktree of the returned repo.
    const registered = (repo: Repo, alreadyExisted: boolean) => ({
      repo,
      alreadyExisted,
      ...(kind === 'auto'
        ? { selectedPath: repo.kind === 'folder' ? repo.path : gitInfo?.rootPath }
        : {})
    })
    const localRepos = (): Repo[] =>
      store.getRepos().filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
    const target = await resolveProjectRegistrationTarget({
      getRepos: localRepos,
      path,
      gitInfo,
      source
    })
    if ('existing' in target) {
      return registered(target.existing, true)
    }
    const detected = await detectRepoLocalMetadata({
      repoPath: target.path,
      kind: target.kind,
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
    // Another registration can finish while icon discovery is pending.
    const raceWinner = await resolveProjectRegistrationTarget({
      getRepos: localRepos,
      path,
      gitInfo,
      source
    })
    if ('existing' in raceWinner) {
      return registered(raceWinner.existing, true)
    }
    const repo = createLocalProjectRecord({
      path: target.path,
      displayName: displayName?.trim() || getRepoName(target.path),
      kind: target.kind,
      detected
    })
    store.addRepo(repo)
    await prepareLocalWorktreeRootForRepo(store, repo)
    return registered(repo, false)
  })
}
