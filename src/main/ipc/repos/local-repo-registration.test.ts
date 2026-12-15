import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { expect, it, vi } from 'vitest'
import { createLocalProjectRecord } from '../../workspaces/catalog/local-project-record'
import { mergeWorktreeMetaForWrite } from '../../persistence/loading-store/worktree-metadata/worktree-meta-write-normalization'
import type { Repo } from '../../../shared/repository/repo-types'
import { restoreProjectOnReopen } from '../../workspaces/catalog/project-reopen-restoration'
import { addLocalRepoFromPath } from './local-repo-registration'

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

it('adds a symlink into a registered checkout as its own folder and reuses both identities', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-project-add-')))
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
    const store = {
      getRepos: () => repos,
      addRepo: (repo: Repo) => repos.push(repo),
      getSettings: () => {
        throw new Error('Folder registration must not prepare a Git workspace')
      }
    }
    expect(await addLocalRepoFromPath(store, alias)).toMatchObject({
      repo: { path: alias, displayName: 'shortcut', kind: 'folder' },
      alreadyExisted: false
    })
    expect(await addLocalRepoFromPath(store, child)).toEqual({
      repo: repos[1],
      alreadyExisted: true
    })
    expect(await addLocalRepoFromPath(store, rootAlias)).toEqual({
      repo: parent,
      alreadyExisted: true
    })
    expect(repos).toHaveLength(2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('registers one project for concurrent symlink alias and real folder adds', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-project-race-')))
  try {
    const target = join(dir, 'folder')
    const alias = join(dir, 'alias')
    await mkdir(target)
    await symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir')
    const repos: Repo[] = []
    const store = {
      getRepos: () => repos,
      addRepo: (repo: Repo) => repos.push(repo),
      getSettings: () => {
        throw new Error('Folder registration must not prepare a Git workspace')
      }
    }
    const [first, second] = await Promise.all([
      addLocalRepoFromPath(store, alias, 'folder'),
      addLocalRepoFromPath(store, target, 'folder')
    ])
    expect('error' in first || 'error' in second).toBe(false)
    if ('error' in first || 'error' in second) {
      return
    }
    expect(repos).toHaveLength(1)
    expect(first.repo).toBe(second.repo)
    expect([first.alreadyExisted, second.alreadyExisted].filter(Boolean)).toHaveLength(1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('reveals a hidden project and only unarchives the selected host’s synthetic root', () => {
  const repo = {
    ...createLocalProjectRecord({ path: '/app', displayName: 'app', kind: 'folder' }),
    id: 'local-app',
    hiddenAt: 12
  }
  const archived = mergeWorktreeMetaForWrite(undefined, { isArchived: true, comment: 'keep' })
  const rows = new Map([
    ['local|local-app::/app', archived],
    ['local|local-app::/app::workspace:other', archived],
    ['runtime:other|local-app::/app', archived]
  ])
  const opened = restoreProjectOnReopen(
    {
      updateRepo: (_, updates) => ({ ...repo, hiddenAt: updates.hiddenAt ?? undefined }),
      getWorktreeMetaForHost: (id, hostId) => rows.get(`${hostId}|${id}`),
      setWorktreeMeta: (target, updates) => {
        const key = `${target.hostId}|${target.id}`
        const next = mergeWorktreeMetaForWrite(rows.get(key), updates)
        rows.set(key, next)
        return next
      }
    },
    repo
  )
  expect(opened).toEqual({ repo: { ...repo, hiddenAt: undefined }, alreadyExisted: false })
  expect(rows.get('local|local-app::/app')).toMatchObject({ isArchived: false, comment: 'keep' })
  expect(rows.get('local|local-app::/app::workspace:other')?.isArchived).toBe(true)
  expect(rows.get('runtime:other|local-app::/app')?.isArchived).toBe(true)
})
