import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  getAppEnvironment,
  setAppEnvironment,
  type AppEnvironment
} from '../../shared/app-lifecycle/app-environment'

const { wslAwareSpawn, spawnCli } = vi.hoisted(() => ({
  wslAwareSpawn: vi.fn(),
  spawnCli: vi.fn()
}))
vi.mock('@tavro/process-host', () => ({ spawnProcess: spawnCli }))
vi.mock('../git/command-runner/host-routing/wsl-aware-spawn', () => ({ wslAwareSpawn }))

const platform = [process.platform, process.arch].join('-')
const binary = process.platform === 'win32' ? 'rg.exe' : 'rg'

let scratch: string | undefined
let worktree: string
let resourceRg: string
let resourceCli: string
let checkoutRg: string
let appEnvironment: AppEnvironment
let resourcesPath: PropertyDescriptor | undefined

beforeEach(async () => {
  vi.resetModules()
  wslAwareSpawn.mockReset()
  spawnCli.mockReset()
  vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', undefined)
  appEnvironment = getAppEnvironment()
  resourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
  scratch = await mkdtemp(join(tmpdir(), 'tavro-packaged-rg-contract-'))
  const root = await realpath(scratch)
  const resourcesDir = join(root, 'Tavro.app', 'Contents', 'Resources')
  const appPath = join(root, 'app-root')
  worktree = join(root, 'worktree')
  const cliName = process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
  resourceCli =
    process.platform === 'darwin'
      ? join(resourcesDir, '..', 'MacOS', cliName)
      : join(resourcesDir, 'bin', cliName)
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
  Object.defineProperty(process, 'resourcesPath', { configurable: true, value: resourcesDir })
  setAppEnvironment({
    ...appEnvironment,
    getAppPath: () => appPath,
    isPackaged: () => true
  })
})

afterEach(async () => {
  vi.unstubAllEnvs()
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
      stdout: new PassThrough(),
      stderr: null,
      kill: vi.fn(() => true)
    })
    queueMicrotask(() => {
      if (outcome === 'missing') {
        child.emit('error', Object.assign(new Error('synthetic spawn ENOENT'), { code: 'ENOENT' }))
      } else {
        child.stdout.end()
        child.emit('close', 1, null)
      }
    })
    return child
  })
}

async function search(): Promise<unknown> {
  const { runRustWorkspaceTextSearch } = await import('./rust-workspace-text-search')
  spawnCli.mockImplementation(() => {
    const cli = Object.assign(new EventEmitter(), {
      pid: 43,
      exitCode: null,
      signalCode: null,
      killed: false,
      kill: vi.fn(),
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough()
    })
    // An empty rg pipe must close stdin before the parser can respond.
    cli.stdin.once('finish', () => {
      cli.stdout.end(JSON.stringify({ status: 'ok', files: [], totalMatches: 0, truncated: false }))
      cli.stderr.end()
      queueMicrotask(() => cli.emit('close', 0, null))
    })
    return cli
  })
  return runRustWorkspaceTextSearch({
    hostManaged: true,
    options: { query: 'packaged-rg-synthetic-needle', rootPath: worktree },
    rootPath: worktree,
    resultRootPath: worktree,
    onSpawn: () => () => {}
  })
}

function expectOnlyPackagedSpawn(): void {
  expect(spawnCli).toHaveBeenCalledExactlyOnceWith({
    program: resourceCli,
    args: ['workspace-search-text'],
    stdio: ['pipe', 'pipe', 'pipe']
  })
  expect(wslAwareSpawn).toHaveBeenCalledExactlyOnceWith(resourceRg, expect.any(Array), {
    cwd: worktree,
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

it('desktop Rust rejects missing packaged rg without checkout or PATH fallback', async () => {
  await putInertMarker(checkoutRg)
  stubRgOutcome('missing')

  await expect(search()).rejects.toThrow("Tavro's bundled search tool (ripgrep) could not start")
  expectOnlyPackagedSpawn()
})

it('desktop Rust preserves no-match from packaged rg', async () => {
  await putInertMarker(resourceRg)
  stubRgOutcome('no-match')

  await expect(search()).resolves.toEqual({ files: [], totalMatches: 0, truncated: false })
  expectOnlyPackagedSpawn()
})
