import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProjectHostSetup } from '../../../shared/project/project-types'
import type { Repo } from '../../../shared/repository/repo-types'
import { resolveProjectHostSetupPathUpdate } from './repo-path-update'
import { ProjectHostSetupPersistenceOperations } from '../../persistence/tracking-repos/project-host-setup-update'
import { RepoUpdatePersistenceOperations } from '../../persistence/tracking-repos/repo-update-operations'
import { applyProjectHostSetupCompatibilityState } from '../../persistence/tracking-repos/project-host-compatibility'
import type { PersistedState } from '../../../shared/tavro-profiles/persisted-state-types'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function initGitRepo(dir: string): void {
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' })
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('project host setup path and name updates', () => {
  it('resolves a valid git repo path and rejects non-git or duplicate paths', async () => {
    const root = makeTempDir('tavro-path-update-')
    const repoA = join(root, 'repo-a')
    const repoB = join(root, 'repo-b')
    const repoC = join(root, 'repo-c')
    const plainDir = join(root, 'plain-dir')
    initGitRepo(repoA)
    initGitRepo(repoB)
    initGitRepo(repoC)
    mkdirSync(plainDir, { recursive: true })

    const repos: Repo[] = [
      {
        id: 'repo-1',
        path: repoA,
        displayName: 'Alpha',
        badgeColor: '#3b82f6',
        addedAt: 1,
        kind: 'git'
      },
      {
        id: 'repo-2',
        path: repoB,
        displayName: 'Beta',
        badgeColor: '#10b981',
        addedAt: 2,
        kind: 'git'
      }
    ]
    const setups: ProjectHostSetup[] = [
      {
        id: 'repo-1',
        projectId: 'repo:repo-1',
        hostId: 'local',
        repoId: 'repo-1',
        path: repoA,
        displayName: 'Alpha',
        setupState: 'ready',
        setupMethod: 'imported-existing-folder',
        createdAt: 1,
        updatedAt: 1
      }
    ]
    const store = {
      getRepos: () => repos,
      getProjectHostSetups: () => setups
    }

    const resolved = await resolveProjectHostSetupPathUpdate(store, {
      setupId: 'repo-1',
      hostId: 'local',
      updates: { path: repoC, displayName: 'Gamma' }
    })
    expect(resolved.updates.path).toMatch(/repo-c$/)
    expect(resolved.updates.displayName).toBe('Gamma')

    await expect(
      resolveProjectHostSetupPathUpdate(store, {
        setupId: 'repo-1',
        hostId: 'local',
        updates: { path: plainDir }
      })
    ).rejects.toThrow(/Not a valid git repository/)

    await expect(
      resolveProjectHostSetupPathUpdate(store, {
        setupId: 'repo-1',
        hostId: 'local',
        updates: { path: repoB }
      })
    ).rejects.toThrow(/Another project is already registered/)
  })

  it('persists updated path and displayName on repo-backed setups and clears stale folderUpgradeGitRootPath', () => {
    const state = {
      repos: [
        {
          id: 'repo-1',
          path: '/tmp/old-project',
          displayName: 'OldName',
          badgeColor: '#3b82f6',
          addedAt: 1,
          kind: 'git',
          folderUpgradeGitRootPath: '/tmp/old-project'
        }
      ],
      projects: [],
      projectHostSetups: [],
      projectGroups: [],
      worktreeMeta: {}
    } as unknown as PersistedState

    applyProjectHostSetupCompatibilityState(state, state.repos)

    const repoOps = new RepoUpdatePersistenceOperations({
      state,
      bumpLocalWorktreeScanGeneration: () => {},
      syncProjectHostSetupCompatibilityState: () =>
        applyProjectHostSetupCompatibilityState(state, state.repos),
      scheduleSave: () => {},
      hydrateRepo: (repo) => ({ ...repo })
    })
    const setupOps = new ProjectHostSetupPersistenceOperations({
      state,
      updateRepo: (target, updates) => repoOps.updateRepo(target, updates),
      scheduleSave: () => {}
    })

    const result = setupOps.updateRepoBackedProjectHostSetup(
      state.projectHostSetups[0],
      state.repos[0],
      {
        path: '/tmp/new-project',
        displayName: 'NewName'
      }
    )

    expect(result?.repo.path).toBe('/tmp/new-project')
    expect(result?.repo.displayName).toBe('NewName')
    expect(result?.repo.folderUpgradeGitRootPath).toBeUndefined()
    expect(result?.setup.path).toBe('/tmp/new-project')
    expect(result?.setup.displayName).toBe('NewName')
    expect(state.projects[0]?.displayName).toBe('NewName')
  })
})
