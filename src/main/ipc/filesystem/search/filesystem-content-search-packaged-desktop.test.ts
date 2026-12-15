import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import type * as ProcessHost from '@tavro/process-host'
import { expect, it, vi } from 'vitest'
import type { SearchOptions, SearchResult } from '../../../../shared/file-search/code-search-types'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'

type Search = (event: { sender: { id: number } }, options: SearchOptions) => Promise<SearchResult>

const { handle, spawnCli, spawnRg, authorizeDesktop } = vi.hoisted(() => ({
  handle: vi.fn<(channel: string, callback: Search) => void>(),
  spawnCli: vi.fn(),
  spawnRg: vi.fn<(command: string, args: string[], options: unknown) => unknown>(),
  authorizeDesktop: vi.fn(async (path: string) => path)
}))

vi.mock('electron', () => ({ ipcMain: { handle } }))
vi.mock('../access/local-file-access-resolution', () => ({
  resolveDesktopAuthorizedPath: authorizeDesktop
}))
vi.mock('@tavro/process-host', async (importOriginal) => ({
  ...(await importOriginal<typeof ProcessHost>()),
  spawnProcess: spawnCli
}))
vi.mock('../../../git/command-runner/host-routing/wsl-aware-spawn', () => ({
  wslAwareSpawn: spawnRg
}))

const row = JSON.stringify({
  type: 'match',
  data: {
    path: { text: './a.txt' },
    lines: { text: 'hit\n' },
    line_number: 1,
    submatches: [{ start: 0, end: 3 }]
  }
})

function syntheticPeers(result: SearchResult) {
  const chunks: Buffer[] = []
  spawnCli.mockImplementation(() => {
    const cli = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn()
    })
    cli.stdin.on('data', (chunk: Buffer) => chunks.push(chunk))
    cli.stdin.once('end', () => {
      cli.stdout.once('end', () => cli.emit('close', 0, null))
      cli.stdout.end(JSON.stringify({ status: 'ok', ...result }))
      cli.stderr.end()
    })
    return cli
  })
  spawnRg.mockImplementation(() => {
    const rg = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn(() => true)
    })
    rg.stdout.once('end', () => queueMicrotask(() => rg.emit('close', 0, null)))
    queueMicrotask(() => {
      rg.stdout.end(row)
      rg.stderr.end()
    })
    return rg
  })
  return chunks
}

async function marker(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, 'not executable', { mode: 0o600 })
}

it('5.2 packaged desktop uses its own parser and rg for a positive local search', async () => {
  vi.resetModules()
  const { getAppEnvironment, setAppEnvironment } =
    await import('../../../../shared/app-lifecycle/app-environment')
  const previous = getAppEnvironment()
  const descriptor = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
  const scratch = await mkdtemp(join(await realpath(tmpdir()), 'tavro-desktop-search-'))
  try {
    const resources =
      process.platform === 'darwin'
        ? join(scratch, 'Tavro.app', 'Contents', 'Resources')
        : join(scratch, 'resources')
    const suffix = process.platform === 'win32' ? '.exe' : ''
    const platform = `${process.platform}-${process.arch}`
    const cliDir =
      process.platform === 'darwin' ? join(resources, '..', 'MacOS') : join(resources, 'bin')
    const cli = join(cliDir, `tavro-rust${suffix}`)
    const rg = join(resources, 'ripgrep', platform, `rg${suffix}`)
    await marker(cli)
    await marker(rg)
    const rootPath = join(scratch, 'workspace')
    await mkdir(rootPath)
    await mkdir(join(scratch, 'profile'))
    const filePath = join(rootPath, 'a.txt')
    await writeFile(filePath, 'hit\n')
    vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', undefined)
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: resources })
    setAppEnvironment({
      ...previous,
      getPath: () => join(scratch, 'profile'),
      getAppPath: () => join(resources, 'app.asar'),
      isPackaged: () => true
    })

    const { registerFilesystemContentSearchHandler } =
      await import('./filesystem-content-search-handler')
    const activeTextSearches = new Map<string, ChildProcess>()
    const store = { getSettings: () => ({ workspaceDir: rootPath }), getRepos: () => [] }
    const context = { activeTextSearches, store }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the local workspace and empty repo list are needed.
    registerFilesystemContentSearchHandler(context as unknown as FilesystemHandlerContext)
    const callbacks = handle.mock.calls.filter(([channel]) => channel === 'fs:search')
    expect(callbacks).toHaveLength(1)
    const [, search] = callbacks[0]
    const expected = {
      files: [
        {
          filePath,
          relativePath: 'a.txt',
          matches: [{ line: 1, column: 1, matchLength: 3, lineContent: 'hit' }],
          matchCount: 1
        }
      ],
      totalMatches: 1,
      truncated: false
    }
    const chunks = syntheticPeers(expected)
    const result = await search({ sender: { id: 52 } }, { rootPath, query: 'hit', maxResults: 4 })
    expect(spawnCli).toHaveBeenCalledExactlyOnceWith({
      program: cli,
      args: ['workspace-search-text'],
      stdio: ['pipe', 'pipe', 'pipe']
    })
    expect(spawnRg).toHaveBeenCalledExactlyOnceWith(rg, expect.arrayContaining(['--json']), {
      cwd: rootPath,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    expect(spawnRg.mock.calls[0][1].slice(-3)).toEqual(['--', 'hit', '.'])
    const [header, ...records] = Buffer.concat(chunks).toString('utf8').split('\n')
    expect(JSON.parse(header)).toMatchObject({
      rootPath,
      resultRootPath: rootPath,
      maxResults: 4,
      source: { kind: 'stdin_framed' }
    })
    expect(records).toEqual([row, ''])
    expect(result).toStrictEqual(expected)
    expect(activeTextSearches.size).toBe(0)
  } finally {
    setAppEnvironment(previous)
    if (descriptor) {
      Object.defineProperty(process, 'resourcesPath', descriptor)
    } else {
      Reflect.deleteProperty(process, 'resourcesPath')
    }
    vi.unstubAllEnvs()
    vi.resetModules()
    await rm(scratch, { recursive: true, force: true })
  }
})
