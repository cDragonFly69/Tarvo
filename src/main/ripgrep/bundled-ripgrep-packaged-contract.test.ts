import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  getAppEnvironment,
  setAppEnvironment,
  type AppEnvironment
} from '../../shared/app-lifecycle/app-environment'

const { wslAwareSpawn } = vi.hoisted(() => ({ wslAwareSpawn: vi.fn() }))
vi.mock('../git/command-runner/host-routing/wsl-aware-spawn', () => ({ wslAwareSpawn }))

const platform = [process.platform, process.arch].join('-')
const binary = process.platform === 'win32' ? 'rg.exe' : 'rg'

let scratch: string | undefined
let worktree: string
let resourceRg: string
let checkoutRg: string
let appEnvironment: AppEnvironment
let resourcesPath: PropertyDescriptor | undefined

beforeEach(async () => {
  vi.resetModules()
  wslAwareSpawn.mockReset()
  appEnvironment = getAppEnvironment()
  resourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
  scratch = await mkdtemp(join(tmpdir(), 'tavro-packaged-rg-contract-'))
  const root = await realpath(scratch)
  const resourcesDir = join(root, 'Tavro.app', 'Contents', 'Resources')
  const appPath = join(root, 'app-root')
  worktree = join(root, 'worktree')
  resourceRg = join(resourcesDir, 'ripgrep', platform, binary)
  checkoutRg = join(
    appPath,
    'node_modules',
    '@vscode',
    'ripgrep-universal',
    'bin',
    platform,
    binary
  )
  await mkdir(worktree, { recursive: true })
  const builtRustBinary = join(
    process.cwd(),
    'native',
    'tavro-rust',
    '.build',
    platform,
    process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
  )
  const packagedRustBinary =
    process.platform === 'darwin'
      ? join(resourcesDir, '..', 'MacOS', 'tavro-rust')
      : join(resourcesDir, 'bin', process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust')
  await mkdir(dirname(packagedRustBinary), { recursive: true })
  await symlink(builtRustBinary, packagedRustBinary)
  Object.defineProperty(process, 'resourcesPath', { configurable: true, value: resourcesDir })
  setAppEnvironment({
    ...appEnvironment,
    getAppPath: () => appPath,
    isPackaged: () => true
  })
})

afterEach(async () => {
  setAppEnvironment(appEnvironment)
  if (resourcesPath) {
    Object.defineProperty(process, 'resourcesPath', resourcesPath)
  } else {
    Reflect.deleteProperty(process, 'resourcesPath')
  }
  if (scratch) {
    await rm(scratch, { recursive: true, force: true })
    scratch = undefined
  }
})

async function putInertMarker(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, 'synthetic marker, not an executable', { mode: 0o600 })
}

function stubRgOutcome(outcome: 'missing' | 'no-match'): void {
  wslAwareSpawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), {
      pid: outcome === 'missing' ? undefined : 42,
      stdout: null,
      stderr: null,
      kill: vi.fn(() => true)
    })
    queueMicrotask(() => {
      if (outcome === 'missing') {
        child.emit('error', Object.assign(new Error('synthetic spawn ENOENT'), { code: 'ENOENT' }))
      } else {
        child.emit('close', 1, null)
      }
    })
    return child
  })
}

async function search(): Promise<unknown> {
  const { runBundledRipgrepTextSearch } = await import('./bundled-ripgrep-text-search')
  return runBundledRipgrepTextSearch({
    options: { query: 'packaged-rg-synthetic-needle', rootPath: worktree },
    rootPath: worktree,
    resultRootPath: worktree,
    onSpawn: () => () => {}
  })
}

function expectOnlyPackagedSpawn(): void {
  expect(wslAwareSpawn).toHaveBeenCalledExactlyOnceWith(resourceRg, expect.any(Array), {
    cwd: worktree,
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

it('rejects a missing packaged rg without falling back to the checkout or PATH', async () => {
  await putInertMarker(checkoutRg)
  stubRgOutcome('missing')

  await expect(search()).rejects.toThrow("Tavro's bundled search tool (ripgrep) could not start")
  expectOnlyPackagedSpawn()
})

it('preserves a normal no-match response from the installed packaged rg', async () => {
  await putInertMarker(resourceRg)
  stubRgOutcome('no-match')

  await expect(search()).resolves.toEqual({ files: [], totalMatches: 0, truncated: false })
  expectOnlyPackagedSpawn()
})
