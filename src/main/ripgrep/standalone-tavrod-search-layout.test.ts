import type * as ChildProcessModule from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import type * as ProcessHostModule from '@tavro/process-host'
import { expect, it, vi } from 'vitest'
import { getAppEnvironment, setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { tavrodRipgrepArtifact } from '../../shared/remote-runtime/tavrod-distribution/tavrod-artifacts'
import { createNodeServiceEnvironment } from '../backend/node-service-environment'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'

const { spawn, spawnProcess } = vi.hoisted(() => ({
  spawn: vi.fn(),
  spawnProcess: vi.fn(() => {
    throw new Error('standalone tavrod must not launch a Rust search peer')
  })
}))

// Keep both resolvers, the host router and the legacy parser real. Only intercept launchers.
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcessModule>()),
  spawn
}))
vi.mock('@tavro/process-host', async (importOriginal) => ({
  ...(await importOriginal<typeof ProcessHostModule>()),
  spawnProcess
}))
vi.mock('../ipc/filesystem/access/filesystem-auth', () => ({
  resolveAuthorizedPath: async (path: string) => path
}))

function matchingRg() {
  const stdout = new PassThrough()
  const child = Object.assign(new EventEmitter(), { pid: 42, stdout, stderr: null })
  const row = {
    type: 'match',
    data: {
      path: { text: './a.txt' },
      lines: { text: 'hit\n' },
      line_number: 1,
      absolute_offset: 0,
      submatches: [{ match: { text: 'hit' }, start: 0, end: 3 }]
    }
  }
  stdout.once('end', () => child.emit('close', 0, null))
  queueMicrotask(() => stdout.end(`${JSON.stringify(row)}\n`))
  return child
}

it('standalone tavrod searches through its local provider with only install-root rg', async () => {
  const previous = getAppEnvironment()
  const resources = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
  const scratch = await mkdtemp(join(tmpdir(), 'tavro-tavrod-search-layout-'))
  try {
    vi.resetModules()
    vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', undefined)
    expect(Reflect.deleteProperty(process, 'resourcesPath')).toBe(true)
    expect(process.resourcesPath).toBeUndefined()
    const root = await realpath(scratch)
    const install = join(root, 'install')
    const worktree = join(root, 'worktree')
    const platform = [process.platform, process.arch].join('-')
    const rg = join(install, tavrodRipgrepArtifact(platform))
    await mkdir(dirname(rg), { recursive: true })
    await writeFile(rg, 'inert package marker', { mode: 0o600 })
    await mkdir(worktree)
    await writeFile(join(worktree, 'a.txt'), 'hit\n')
    const { environment } = createNodeServiceEnvironment({
      getPath: (name) => join(root, name),
      getAppPath: () => install,
      getVersion: () => '0.0.0-tavrod',
      isPackaged: () => true
    })
    setAppEnvironment(environment)

    const { resolveRustRuntimePath } = await import('../rust-runtime/rust-runtime-path')
    const binary = process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
    expect(resolveRustRuntimePath()).toBe(join(install, 'bin', binary))
    await expect(stat(resolveRustRuntimePath())).rejects.toMatchObject({ code: 'ENOENT' })
    const { requireRuntimeFileProvider } = await import('../runtime/files/file-target')
    const store = { getSettings: () => ({ workspaceDir: worktree }), getRepos: () => [] }
    const provider = requireRuntimeFileProvider(
      { executionHostId: 'local' },
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this unanchored fixture needs only getRepos and getSettings.
      { requireStore: () => store as unknown as RuntimeStore }
    )
    spawn.mockImplementation(matchingRg)
    const result = await provider.search({ rootPath: worktree, query: 'hit', caseSensitive: true })

    expect(spawnProcess).not.toHaveBeenCalled()
    expect(spawn).toHaveBeenCalledExactlyOnceWith(
      rg,
      expect.arrayContaining(['--json', '--', 'hit', '.']),
      expect.objectContaining({ cwd: worktree, stdio: ['ignore', 'pipe', 'pipe'] })
    )
    expect(result).toEqual({
      files: [
        {
          filePath: join(worktree, 'a.txt'),
          relativePath: 'a.txt',
          matchCount: 1,
          matches: [{ line: 1, column: 1, matchLength: 3, lineContent: 'hit' }]
        }
      ],
      totalMatches: 1,
      truncated: false
    })
  } finally {
    vi.unstubAllEnvs()
    setAppEnvironment(previous)
    if (resources) {
      Object.defineProperty(process, 'resourcesPath', resources)
    } else {
      Reflect.deleteProperty(process, 'resourcesPath')
    }
    vi.doUnmock('node:child_process')
    vi.doUnmock('@tavro/process-host')
    vi.resetModules()
    await rm(scratch, { recursive: true, force: true })
  }
})
