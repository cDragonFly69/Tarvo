import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { awaitWindowsHostGitEnvironmentReady } from '../../git/command-runner/host-routing/windows-host-git-environment'
import { getRepoName } from '../../git/repositories/repository-name'
import { inspectGitRepoForRegistrationAsync } from '../../git/repositories/discovery/repo-detection'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../shared/repository/appearance/repo-badge-color'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { Repo } from '../../../shared/repository/repo-types'
import { detectRepoLocalMetadata } from '../../repository-icons/repo-icon-autodetect'
import { prepareLocalWorktreeRootForRepo } from '../../workspaces/creation/worktree-root-preparation'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { runtimeRepoIsRegistrationCandidate } from '../workspaces/catalog/runtime-worktree-selection'
import { refuseWslHostWindowsDrivePath } from '../terminal/launch/wsl-host-windows-drive-guard'
import { describeWslUncAccessDenied } from '../../wsl/filesystem/wsl-unc-access-denied'
import { getResolvedFolderWorkspacePathStatus } from '../../project-groups/folder-workspace-path-status'
import { runAsWslUserAct, wslDistroForPath } from '../../wsl/filesystem/wsl-unc-access-gate'
import {
  resolveProjectRegistrationTarget,
  type ProjectAddSource
} from '../../workspaces/catalog/project-registration-target'
import { restoreProjectOnReopen } from '../../workspaces/catalog/project-reopen-restoration'

export type RuntimeRepositoryAddDependencies = {
  getStore: () => RuntimeStore | null
  invalidateResolvedWorktrees: () => void
  invalidateWorktreeScan: (repoId: string) => void
  notifyReposChanged: () => void
}

export class RuntimeRepositoryAdder {
  private readonly addQueues = new Map<string, Promise<void>>()

  constructor(private readonly deps: RuntimeRepositoryAddDependencies) {}

  add(
    path: string,
    kind: 'git' | 'folder' = 'git',
    executionHostId?: ExecutionHostId | null,
    displayName?: string,
    source: ProjectAddSource = 'project'
  ): Promise<Repo> {
    return runKeyedSerializedOperation(this.addQueues, 'add', () =>
      this.addSerialized(path, kind, executionHostId, displayName, source)
    )
  }

  private async addSerialized(
    path: string,
    kind: 'git' | 'folder',
    executionHostId: ExecutionHostId | null | undefined,
    displayName: string | undefined,
    source: ProjectAddSource
  ): Promise<Repo> {
    const store = this.requireStore()
    if (!isAbsolute(path)) {
      throw new Error('Project path must be an absolute path')
    }
    await refuseWslHostWindowsDrivePath(path)
    if (kind === 'folder') {
      await validateFolderPath(store, path)
    }
    if (kind === 'git') {
      await awaitWindowsHostGitEnvironmentReady({ cwd: path })
    }
    const gitInfo = kind === 'git' ? await inspectGitRepoForRegistrationAsync(path) : null
    if (gitInfo && !gitInfo.isRepo) {
      throw new Error(
        (await describeWslUncAccessDenied(path, store.getSettings())) ??
          `Not a valid git repository: ${path}`
      )
    }
    const sameHostRepos = (): Repo[] =>
      store.getRepos().filter((repo) => runtimeRepoIsRegistrationCandidate(repo, executionHostId))
    const registrationInput = () => ({ getRepos: sameHostRepos, path, gitInfo, source })
    const target = await resolveProjectRegistrationTarget(registrationInput())
    if ('existing' in target) {
      return this.reuseExisting(store, target.existing, executionHostId)
    }
    // This controller validated/read the path locally; runtime: is the paired-client address, not another machine.
    const detected = await detectRepoLocalMetadata({
      repoPath: target.path,
      kind: target.kind,
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
    const raceWinner = await resolveProjectRegistrationTarget(registrationInput())
    if ('existing' in raceWinner) {
      return this.reuseExisting(store, raceWinner.existing, executionHostId)
    }
    const repo: Repo = {
      id: randomUUID(),
      path: target.path,
      displayName: displayName?.trim() || getRepoName(target.path),
      badgeColor: DEFAULT_REPO_BADGE_COLOR,
      ...(executionHostId != null ? { executionHostId } : {}),
      ...detected,
      addedAt: Date.now(),
      kind: target.kind,
      ...(target.kind === 'git' ? { externalWorktreeVisibilityLegacy: false } : {})
    }
    store.addRepo(repo)
    await prepareLocalWorktreeRootForRepo(store, repo)
    this.invalidate(repo.id)
    return store.getRepo(repo.id) ?? repo
  }

  private reuseExisting(
    store: RuntimeStore,
    existing: Repo,
    executionHostId: ExecutionHostId | null | undefined
  ): Repo {
    let repo = existing
    if (
      existing.executionHostId == null &&
      parseExecutionHostId(executionHostId)?.kind === 'runtime'
    ) {
      repo =
        store.updateRepo(existing, { executionHostId }) ??
        ({ ...existing, executionHostId } as Repo)
    }
    const opened = restoreProjectOnReopen(store, repo)
    if ('error' in opened) {
      throw new Error(opened.error)
    }
    if (repo !== existing || !opened.alreadyExisted) {
      this.invalidate(opened.repo.id)
    }
    return opened.repo
  }

  private requireStore(): RuntimeStore {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    return store
  }

  private invalidate(repoId: string): void {
    this.deps.invalidateResolvedWorktrees()
    this.deps.invalidateWorktreeScan(repoId)
    this.deps.notifyReposChanged()
  }
}

async function validateFolderPath(store: RuntimeStore, path: string): Promise<void> {
  await runAsWslUserAct(wslDistroForPath(path), async () => {
    // This controller serves this filesystem even when a paired client names it runtime:.
    const status = await getResolvedFolderWorkspacePathStatus(
      { folderPath: path },
      LOCAL_EXECUTION_HOST_ID
    )
    if (!status.exists) {
      const accessDenied = await describeWslUncAccessDenied(path, store.getSettings())
      throw new Error(
        accessDenied ??
          (status.reason === 'missing'
            ? `Folder does not exist: ${path}. Choose an existing folder.`
            : status.reason === 'not-directory'
              ? `Path is not a folder: ${path}. Choose a folder instead.`
              : `Cannot access folder: ${path}. Check its permissions and try again.`)
      )
    }
  })
}
