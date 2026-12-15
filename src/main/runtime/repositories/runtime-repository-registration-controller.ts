import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../shared/repository/appearance/repo-badge-color'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { Repo } from '../../../shared/repository/repo-types'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { inspectGitRepoForRegistrationAsync } from '../../git/repositories/discovery/repo-detection'
import {
  getClonePathComparisonKey,
  getSavedProjectPathKeys
} from '../../git/repositories/cloning/repo-clone-path'
import { invalidateAuthorizedRootsCache } from '../../ipc/worktrees/removal/registered-worktree-roots-cache'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'
import { detectRepoLocalMetadata } from '../../repository-icons/repo-icon-autodetect'
import { prepareLocalWorktreeRootForRepo } from '../../workspaces/creation/worktree-root-preparation'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { runtimeRepoIsRegistrationCandidate } from '../workspaces/catalog/runtime-worktree-selection'
import { refuseWslHostWindowsDrivePath } from '../terminal/launch/wsl-host-windows-drive-guard'
import {
  WslHostWindowsDriveRefusalError,
  type WslHostWindowsDriveRefusal
} from '../../../shared/remote-runtime/wsl-hosts/wsl-host-windows-drive-refusal'
import {
  repoCreateFailure,
  type RepoCreateFailure
} from '../../../shared/repository/creation/repo-create-failure-copy'
import { getDefaultCreateProjectParent } from './default-create-project-parent'
import {
  RuntimeRepositoryAdder,
  type RuntimeRepositoryAddDependencies
} from './runtime-repository-add'

type RuntimeRepositoryRegistrationDependencies = RuntimeRepositoryAddDependencies

export class RuntimeRepositoryRegistrationController {
  private readonly adder: RuntimeRepositoryAdder

  constructor(private readonly deps: RuntimeRepositoryRegistrationDependencies) {
    this.adder = new RuntimeRepositoryAdder(deps)
  }

  add(
    path: string,
    kind: 'git' | 'folder' = 'git',
    executionHostId?: ExecutionHostId | null,
    displayName?: string,
    source?: Parameters<RuntimeRepositoryAdder['add']>[4]
  ): Promise<Repo> {
    return this.adder.add(path, kind, executionHostId, displayName, source)
  }

  async create(
    parentPath: string,
    name: string,
    kind: 'git' | 'folder' = 'git'
  ): Promise<
    { repo: Repo } | (RepoCreateFailure & { windowsDriveRefusal?: WslHostWindowsDriveRefusal })
  > {
    const store = this.requireStore()
    const trimmedName = name.trim()
    const trimmedParentPath = parentPath.trim()
    const repoKind: 'git' | 'folder' = kind === 'folder' ? 'folder' : 'git'
    if (!trimmedName) {
      return repoCreateFailure('nameEmpty')
    }
    if (/[\\/]/.test(trimmedName) || trimmedName === '.' || trimmedName === '..') {
      return repoCreateFailure('nameInvalid')
    }
    if (!trimmedParentPath) {
      return repoCreateFailure('parentRequired')
    }
    if (!isAbsolute(trimmedParentPath)) {
      return repoCreateFailure('parentNotAbsolute')
    }
    try {
      await refuseWslHostWindowsDrivePath(trimmedParentPath)
    } catch (error) {
      // An optional field: older clients read only `error`.
      return error instanceof WslHostWindowsDriveRefusalError
        ? { error: error.message, windowsDriveRefusal: error.data }
        : { error: error instanceof Error ? error.message : String(error) }
    }
    const targetPath = join(trimmedParentPath, trimmedName)
    let targetPathKeys = await getSavedProjectPathKeys(targetPath)
    // Qualify by host: identical SSH paths name another machine's directory.
    const findLocalAtTarget = (): Repo | undefined =>
      store
        .getRepos()
        .find(
          (repo) =>
            runtimeRepoIsRegistrationCandidate(repo) &&
            targetPathKeys.includes(getClonePathComparisonKey(repo.path))
        )
    const existing = findLocalAtTarget()
    if (existing) {
      return { repo: existing }
    }

    let createdDir = false
    try {
      await mkdir(trimmedParentPath, { recursive: true })
      const existingStat = await stat(targetPath).catch((error: unknown) => {
        if (isENOENT(error)) {
          return null
        }
        throw error
      })
      if (existingStat) {
        if (!existingStat.isDirectory()) {
          return repoCreateFailure('targetNotFolder', { name: trimmedName })
        }
        if ((await readdir(targetPath)).length > 0) {
          return repoCreateFailure('targetNotEmpty', { name: trimmedName })
        }
      } else {
        await mkdir(targetPath, { recursive: false })
        createdDir = true
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return repoCreateFailure('prepareDirectoryFailed', { detail: message })
    }

    if (repoKind === 'git') {
      const failure = await this.initializeGitRepo(targetPath, createdDir)
      if (failure) {
        return failure
      }
    }
    targetPathKeys = await getSavedProjectPathKeys(targetPath)
    const raceWinner = findLocalAtTarget()
    if (raceWinner) {
      return { repo: raceWinner }
    }
    // Register Git's checkout path so the new project stays its own selected checkout.
    const repoPath =
      repoKind === 'git'
        ? (await inspectGitRepoForRegistrationAsync(targetPath)).rootPath
        : targetPath
    const detected = await detectRepoLocalMetadata({
      repoPath,
      kind: repoKind,
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
    const repo: Repo = {
      id: randomUUID(),
      path: repoPath,
      displayName: trimmedName,
      badgeColor: DEFAULT_REPO_BADGE_COLOR,
      ...detected,
      addedAt: Date.now(),
      kind: repoKind,
      ...(repoKind === 'git' ? { externalWorktreeVisibilityLegacy: false } : {})
    }
    store.addRepo(repo)
    await prepareLocalWorktreeRootForRepo(store, repo)
    invalidateAuthorizedRootsCache()
    this.invalidate(repo.id)
    return { repo: store.getRepo(repo.id) ?? repo }
  }

  private async initializeGitRepo(
    targetPath: string,
    createdDir: boolean
  ): Promise<RepoCreateFailure | null> {
    let step: 'init' | 'commit' = 'init'
    try {
      // Host Git on purpose: the new repo has no project yet, even inside one.
      await gitExecFileAsync(['init'], { cwd: targetPath, hostGit: true })
      step = 'commit'
      await gitExecFileAsync(['commit', '--allow-empty', '-m', 'Initial commit'], {
        cwd: targetPath,
        // Host Git on purpose: the new repo has no project yet, even inside one.
        hostGit: true
      })
      return null
    } catch (error) {
      if (createdDir) {
        await rm(targetPath, { recursive: true, force: true }).catch(() => {})
      } else if (step === 'commit') {
        await rm(join(targetPath, '.git'), {
          recursive: true,
          force: true
        }).catch(() => {})
      }
      const message = error instanceof Error ? error.message : String(error)
      if (step === 'commit' && /Please tell me who you are|user\.name|user\.email/i.test(message)) {
        return repoCreateFailure('gitIdentityMissing')
      }
      return repoCreateFailure(step === 'init' ? 'gitInitFailed' : 'initialCommitFailed', {
        detail: message
      })
    }
  }

  /** Read on this host so a paired client suggests this host's Workspace Directory, not its own. */
  defaultCreateParent(): string {
    return getDefaultCreateProjectParent(this.requireStore().getSettings())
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
