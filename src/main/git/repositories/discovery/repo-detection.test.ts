import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getGitRepoRootAsync, inspectGitRepoForRegistrationAsync } from './repo-detection'
import { runGitRepoCommands } from './repo-detection-command'
import { scanGitMarkerCommands, scanGitMarkerSync } from './repo-git-marker-scan'

const guard = vi.hoisted(() => ({ root: '' }))
vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof NodeFs>()
  const check = (path: unknown) => {
    if (guard.root && String(path).startsWith(guard.root)) {
      throw new Error('Synchronous repository file access during asynchronous discovery')
    }
  }
  return {
    ...original,
    statSync: (...args: Parameters<typeof original.statSync>) => {
      check(args[0])
      return original.statSync(...args)
    },
    readFileSync: (...args: Parameters<typeof original.readFileSync>) => {
      check(args[0])
      return original.readFileSync(...args)
    },
    realpathSync: Object.assign(
      (...args: Parameters<typeof original.realpathSync>) => {
        check(args[0])
        return original.realpathSync(...args)
      },
      {
        native: (...args: Parameters<typeof original.realpathSync.native>) => {
          check(args[0])
          return original.realpathSync.native(...args)
        }
      }
    )
  }
})

let root: string
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'tavro-repo-discovery-')))
})
afterEach(async () => {
  guard.root = ''
  await rm(root, { recursive: true, force: true })
})

async function marker(repo: string): Promise<void> {
  const git = join(repo, '.git')
  await mkdir(join(git, 'objects'), { recursive: true })
  await mkdir(join(git, 'refs'), { recursive: true })
  await writeFile(join(git, 'HEAD'), 'ref: refs/heads/main\n')
  await writeFile(join(git, 'config'), '[core]\n bare = false\n')
}

it('keeps lexical aliases only within the same repository and resolves cross-repository links', async () => {
  const source = join(root, 'source')
  const target = join(root, '目标 café 😀')
  const nested = join(target, 'nested')
  const alias = join(root, 'alias')
  const crossing = join(source, 'crossing')
  await marker(source)
  await marker(target)
  await mkdir(nested)
  await symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir')
  await symlink(nested, crossing, process.platform === 'win32' ? 'junction' : 'dir')
  const cases = [
    [join(alias, 'nested'), alias],
    [crossing, target]
  ]
  for (const [input, expected] of cases) {
    expect(scanGitMarkerSync(input)).toEqual({ status: 'valid', rootPath: expected })
  }
  guard.root = root
  for (const [input, expected] of cases) {
    expect(await runGitRepoCommands(scanGitMarkerCommands(input))).toEqual({
      status: 'valid',
      rootPath: expected
    })
  }
})

it('stops at an invalid nested marker and does not treat non-bare .git internals as a checkout', async () => {
  await marker(root)
  const nested = join(root, 'nested')
  await mkdir(nested)
  await writeFile(join(nested, '.git'), 'gitdir: missing\n')
  guard.root = root
  expect(await runGitRepoCommands(scanGitMarkerCommands(nested))).toEqual({ status: 'invalid' })
  expect(await runGitRepoCommands(scanGitMarkerCommands(join(root, '.git', 'objects')))).toEqual({
    status: 'absent'
  })
})

it('registers a real checkout asynchronously while missing paths remain unregistered', async () => {
  const config = join(root, 'empty-git-config')
  await writeFile(config, '')
  const initialized = await runProcess(
    {
      program: 'git',
      args: ['init', root],
      cwd: root,
      timeoutMs: 5_000,
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config }
    },
    'tail'
  )
  expect(initialized.code).toBe(0)
  const nested = join(root, '中文 nested')
  const missing = join(nested, 'missing')
  await mkdir(nested)
  guard.root = root
  expect(await inspectGitRepoForRegistrationAsync(nested)).toEqual({
    isRepo: true,
    rootPath: root,
    mainRepoPath: null
  })
  expect(await inspectGitRepoForRegistrationAsync(missing)).toEqual({
    isRepo: false,
    rootPath: missing,
    mainRepoPath: null
  })
  expect(await getGitRepoRootAsync(missing)).toBe(missing)
})
import type * as NodeFs from 'node:fs'
