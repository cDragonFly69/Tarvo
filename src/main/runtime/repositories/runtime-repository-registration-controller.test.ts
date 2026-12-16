import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { expect, it, vi } from 'vitest'
import { mergeWorktreeMetaForWrite } from '../../persistence/loading-store/worktree-metadata/worktree-meta-write-normalization'
import { partialRuntimeStore } from '../construction/test-context/runtime-store-partial-fixture'
import { createLocalProjectRecord } from '../../workspaces/catalog/local-project-record'
import type { Repo } from '../../../shared/repository/repo-types'
import { RuntimeRepositoryRegistrationController } from './runtime-repository-registration-controller'

vi.mock('../../repository-icons/repo-icon-autodetect', () => ({
  detectRepoLocalMetadata: async () => {
    await new Promise((resolve) => setImmediate(resolve))
    return {}
  }
}))
vi.mock('../../workspaces/catalog/rust-workspace-catalog-client', () => ({
  async findProjectAtSameRealPathViaRust(repos: Repo[], path: string) {
    const target = await realpath(path)
    for (const repo of repos) {
      if ((await realpath(repo.path)) === target) {
        return repo
      }
    }
    return null
  }
}))

function createController(store: ReturnType<typeof partialRuntimeStore>) {
  return new RuntimeRepositoryRegistrationController({
    getStore: () => store,
    invalidateResolvedWorktrees: () => {},
    invalidateWorktreeScan: () => {},
    notifyReposChanged: () => {}
  })
}

it('registers a subfolder inside a tracked checkout as its own folder on runtime add', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-runtime-add-')))
  try {
    const root = join(dir, 'parent')
    const child = join(root, 'plugins', 'app')
    const alias = join(dir, 'shortcut')
    const rootAlias = join(dir, 'checkout')
    await mkdir(child, { recursive: true })
    await runProcess({ program: 'git', args: ['init', root], cwd: dir, timeoutMs: 5000 }, 'tail')
    const type = process.platform === 'win32' ? 'junction' : 'dir'
    await symlink(child, alias, type)
    await symlink(root, rootAlias, type)
    const parent = createLocalProjectRecord({ path: root, displayName: 'parent', kind: 'git' })
    const repos = [parent]
    const store = partialRuntimeStore({
      getRepos: () => repos,
      getRepo: (id) => repos.find((repo) => repo.id === id),
      addRepo: (repo) => {
        repos.push(repo)
      },
      getSettings: () => ({ workspaceDir: dir, nestWorkspaces: false })
    })
    const controller = createController(store)
    const added = await controller.add(alias)
    expect(added).toMatchObject({ path: alias, displayName: 'shortcut', kind: 'folder' })
    expect(await controller.add(child)).toEqual(added)
    expect(await controller.add(rootAlias)).toEqual(parent)
    expect(repos).toHaveLength(2)
    repos.length = 0
    const reopened = await controller.add(child)
    expect(reopened).toMatchObject({ path: child, kind: 'folder' })
    expect(await controller.add(alias)).toEqual(reopened)
    expect(repos).toHaveLength(1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('restores a hidden project and its metadata archive when runtime add reuses it on the same host', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-runtime-restore-')))
  try {
    const appPath = join(dir, 'app')
    await mkdir(appPath)
    const hostId = 'runtime:host-a' as const
    const repo: Repo = {
      ...createLocalProjectRecord({ path: appPath, displayName: 'app', kind: 'folder' }),
      id: 'rt-app',
      executionHostId: hostId,
      hiddenAt: 12
    }
    const repos = [repo]
    const archived = mergeWorktreeMetaForWrite(undefined, { isArchived: true, comment: 'keep' })
    const rows = new Map([
      [`${hostId}|rt-app::${appPath}`, archived],
      [`runtime:other|rt-app::${appPath}`, archived]
    ])
    const store = partialRuntimeStore({
      getRepos: () => repos,
      getRepo: (id) => repos.find((entry) => entry.id === id),
      addRepo: (entry) => {
        repos.push(entry)
      },
      updateRepo: (target, updates) => {
        const index = repos.findIndex((entry) => entry.id === target.id)
        if (index === -1) {
          return null
        }
        const next = { ...repos[index], ...updates } as Repo
        if ('hiddenAt' in updates && updates.hiddenAt == null) {
          delete next.hiddenAt
        }
        repos[index] = next
        return next
      },
      getWorktreeMetaForHost: (id, hostId) => rows.get(`${hostId}|${id}`),
      setWorktreeMeta: (target, updates) => {
        const key = `${target.hostId}|${target.id}`
        const next = mergeWorktreeMetaForWrite(rows.get(key), updates)
        rows.set(key, next)
        return next
      },
      getSettings: () => ({ workspaceDir: dir, nestWorkspaces: false })
    })
    const controller = createController(store)
    const restored = await controller.add(appPath, 'folder')
    expect(restored.hiddenAt).toBeUndefined()
    expect(rows.get(`${hostId}|rt-app::${appPath}`)).toMatchObject({
      isArchived: false,
      comment: 'keep'
    })
    expect(rows.get(`runtime:other|rt-app::${appPath}`)?.isArchived).toBe(true)
    expect(repos).toHaveLength(1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
