import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type {
  ProjectHostSetup,
  ProjectHostSetupUpdateArgs
} from '../../../shared/project/project-types'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  getRepoRoutingConnectionId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { findProjectHostSetup } from '../../../shared/project/host-setup/project-host-setup-target'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import { awaitWindowsHostGitEnvironmentReady } from '../../git/command-runner/host-routing/windows-host-git-environment'
import { inspectGitRepoForRegistrationAsync } from '../../git/repositories/discovery/repo-detection'
import { describeWslUncAccessDenied } from '../../wsl/filesystem/wsl-unc-access-denied'
import { findProjectAtSameRealPath } from './project-realpath-identity'

type ProjectHostSetupPathStore = {
  getRepos: () => Repo[]
  getProjectHostSetups?: () => ProjectHostSetup[]
  getSettings?: () => { experimentalWslHosts?: boolean; localWindowsRuntimeDefault?: unknown }
}

/** Validate and canonicalize a repo-backed host setup path change before persisting it. */
export async function resolveProjectHostSetupPathUpdate(
  store: ProjectHostSetupPathStore,
  args: ProjectHostSetupUpdateArgs,
  allowRuntimeHost = false
): Promise<ProjectHostSetupUpdateArgs> {
  if (args.updates.path === undefined) {
    return args
  }
  const setup = findProjectHostSetup(store.getProjectHostSetups?.() ?? [], args)
  if (!setup) {
    return args
  }
  const trimmedPath = args.updates.path.trim()
  const repo = setup.repoId
    ? store
        .getRepos()
        .find(
          (entry) => entry.id === setup.repoId && getRepoExecutionHostId(entry) === setup.hostId
        )
    : undefined
  if (!repo) {
    return {
      ...args,
      updates: {
        ...args.updates,
        path: trimmedPath
      }
    }
  }
  if (!trimmedPath) {
    throw new Error('Project path cannot be empty.')
  }
  if (trimmedPath.includes('\0')) {
    throw new Error('Project path must be an absolute directory path.')
  }
  if (trimmedPath === repo.path) {
    return {
      ...args,
      updates: {
        ...args.updates,
        path: trimmedPath
      }
    }
  }

  const hostId = getRepoExecutionHostId(repo)
  const isLocalFilesystemHost =
    !getRepoRoutingConnectionId(repo) &&
    (hostId === LOCAL_EXECUTION_HOST_ID ||
      (allowRuntimeHost && parseExecutionHostId(hostId)?.kind === 'runtime'))

  let resolvedPath = trimmedPath
  const sameHostOtherRepos = store
    .getRepos()
    .filter((candidate) => candidate.id !== repo.id && getRepoExecutionHostId(candidate) === hostId)

  if (isLocalFilesystemHost) {
    if (!isAbsolute(trimmedPath)) {
      throw new Error('Project path must be an absolute directory path.')
    }
    let directoryStats
    try {
      directoryStats = await stat(trimmedPath)
    } catch {
      throw new Error(`Not a directory: ${trimmedPath}`)
    }
    if (!directoryStats.isDirectory()) {
      throw new Error(`Not a directory: ${trimmedPath}`)
    }
    if (!isFolderRepo(repo)) {
      await awaitWindowsHostGitEnvironmentReady({ cwd: trimmedPath })
      const gitInfo = await inspectGitRepoForRegistrationAsync(trimmedPath)
      if (!gitInfo.isRepo) {
        const wslError = store.getSettings
          ? await describeWslUncAccessDenied(
              trimmedPath,
              store.getSettings() as Parameters<typeof describeWslUncAccessDenied>[1]
            )
          : null
        throw new Error(wslError ?? `Not a valid git repository: ${trimmedPath}`)
      }
      resolvedPath = gitInfo.rootPath ?? trimmedPath
    }
    const existingAtRealPath = await findProjectAtSameRealPath(sameHostOtherRepos, resolvedPath)
    if (existingAtRealPath) {
      throw new Error(`Another project is already registered at ${resolvedPath}.`)
    }
  } else if (
    !trimmedPath.startsWith('/') &&
    !trimmedPath.startsWith('~') &&
    !isAbsolute(trimmedPath)
  ) {
    throw new Error('Project path must be an absolute directory path.')
  }

  const resolvedPathKey = normalizeRuntimePathForComparison(resolvedPath)
  const duplicateRepo = sameHostOtherRepos.find(
    (candidate) => normalizeRuntimePathForComparison(candidate.path) === resolvedPathKey
  )
  if (duplicateRepo) {
    throw new Error(`Another project is already registered at ${resolvedPath}.`)
  }

  return {
    ...args,
    updates: {
      ...args.updates,
      path: resolvedPath
    }
  }
}
