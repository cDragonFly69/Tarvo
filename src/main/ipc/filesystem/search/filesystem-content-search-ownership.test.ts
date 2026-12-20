import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { setImmediate as turn } from 'node:timers/promises'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchOptions, SearchResult } from '../../../../shared/file-search/code-search-types'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'

const { handle, lookup, spawnCli, spawnRg, stop } = vi.hoisted(() => ({
  handle: vi.fn(),
  lookup: vi.fn<() => Promise<string>>(),
  spawnCli: vi.fn(),
  spawnRg: vi.fn(),
  stop: vi.fn()
}))

vi.mock('electron', () => ({ ipcMain: { handle } }))
vi.mock('../access/local-file-access-resolution', () => ({
  resolveDesktopAuthorizedPath: async (path: string) => (path === '/alias' ? '/repo' : path)
}))
vi.mock('../../worktrees/local-worktree-runtime-options', () => ({
  getLocalGitOptionsForRegisteredWorktree: () => ({})
}))
vi.mock('../../../ripgrep/bundled-ripgrep-wsl-routing', () => ({
  resolveBundledRipgrepWslRouting: () => ({})
}))
vi.mock('../../../ripgrep/bundled-ripgrep-path', () => ({
  bundledRipgrepCommandAsync: lookup,
  bundledRipgrepUnavailableError: () => new Error('unexpected lookup failure')
}))
vi.mock('../../../rust-runtime/rust-runtime-path', () => ({
  resolveRustRuntimePath: () => 'mock-cli'
}))
vi.mock('@tavro/process-host', () => ({ spawnProcess: spawnCli }))
vi.mock('../../../ripgrep/bundled-ripgrep-spawn', () => ({ spawnResolvedRipgrep: spawnRg }))
vi.mock('../../../ripgrep/bundled-ripgrep-stop', () => ({ stopBundledRipgrep: stop }))

import { registerFilesystemContentSearchHandler } from './filesystem-content-search-handler'

function peer() {
  return Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn()
  })
}

const empty = { files: [], totalMatches: 0, truncated: false }
type Search = (
  event: { sender: EventEmitter & { id: number } },
  args: SearchOptions & { requestToken?: string }
) => Promise<SearchResult>

function fixture() {
  const activeTextSearches: FilesystemHandlerContext['activeTextSearches'] = new Map()
  const cli: ReturnType<typeof peer>[] = []
  const rg: ReturnType<typeof peer>[] = []
  const make = (peers: typeof cli) => () => {
    const child = peer()
    peers.push(child)
    return child
  }
  spawnCli.mockImplementation(make(cli))
  spawnRg.mockImplementation(make(rg))
  lookup.mockResolvedValue('mock-rg')
  let search!: Search
  handle.mockImplementation((channel: string, fn: Search) => {
    if (channel === 'fs:search') {
      search = fn
    }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: path and worktree lookups are mocked; no store calls.
  registerFilesystemContentSearchHandler({ activeTextSearches } as FilesystemHandlerContext)
  const sender = Object.assign(new EventEmitter(), { id: 7 })
  const other = Object.assign(new EventEmitter(), { id: 8 })
  const start = (query: string, requestToken?: string, rootPath = '/repo', from = sender) =>
    Promise.allSettled([search({ sender: from }, { query, requestToken, rootPath })]).then(
      ([outcome]) => outcome
    )
  async function finish() {
    // Complete even unexpected stale peers, so a failing regression leaves no timers behind.
    for (const child of rg) {
      child.stdout.end()
      child.stderr.end()
    }
    await turn()
    for (const child of rg) {
      child.emit('close', 1, null)
    }
    for (const child of cli) {
      child.stdout.end(JSON.stringify({ status: 'ok', ...empty }))
      child.stderr.end()
    }
    await turn()
    for (const child of cli) {
      child.emit('close', 0, null)
    }
  }
  return { start, other, finish, activeTextSearches, rg, cli }
}

describe('5.2 text search pending ownership', () => {
  beforeEach(() => {
    for (const mock of [handle, lookup, spawnCli, spawnRg, stop]) {
      mock.mockReset()
    }
  })

  it.each([true, false])('invalidates pending lookups, token present: %s', async (withToken) => {
    const { start, finish, activeTextSearches, rg, cli } = fixture()
    const a = Promise.withResolvers<string>()
    const b = Promise.withResolvers<string>()
    lookup.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise)
    const first = start('first', withToken ? 'a' : undefined, '/alias')
    await turn()
    const second = start('second', withToken ? 'b' : undefined)
    await turn()
    // Finishing A must not release B's reservation before C supersedes B.
    a.resolve('mock-rg-a')
    await turn()
    const last = start('last', withToken ? 'c' : undefined)
    await turn()
    const newest = activeTextSearches.get('7:/repo')
    b.resolve('mock-rg-b')
    await turn()
    const retained = activeTextSearches.get('7:/repo')
    await finish()
    const aborted = { status: 'rejected', reason: { name: 'AbortError' } }
    expect(await first).toMatchObject(aborted)
    expect(await second).toMatchObject(aborted)
    expect(await last).toEqual({ status: 'fulfilled', value: empty })
    expect(lookup).toHaveBeenCalledTimes(3)
    expect(cli).toHaveLength(1)
    expect(rg).toHaveLength(1)
    expect(spawnRg.mock.calls[0][0]).toBe('mock-rg')
    expect(newest).toBe(rg[0])
    expect(retained).toBe(newest)
    expect(stop).not.toHaveBeenCalled()
    expect(activeTextSearches.size).toBe(0)
  })

  it('keeps pending lookups independent across sender and authorized root', async () => {
    const { start, finish, other, activeTextSearches, rg, cli } = fixture()
    const a = Promise.withResolvers<string>()
    lookup.mockReturnValueOnce(a.promise)
    const first = start('first', 'a')
    await turn()
    const crossWindow = start('second', 'a', '/repo', other)
    const crossRoot = start('third', 'c', '/other')
    await turn()
    a.resolve('mock-rg-a')
    await turn()
    const keys = [...activeTextSearches.keys()].sort()
    await finish()
    for (const result of await Promise.all([first, crossWindow, crossRoot])) {
      expect(result).toEqual({ status: 'fulfilled', value: empty })
    }
    expect(keys).toEqual(['7:/other', '7:/repo', '8:/repo'])
    expect(cli).toHaveLength(3)
    expect(rg).toHaveLength(3)
    expect(stop).not.toHaveBeenCalled()
    expect(activeTextSearches.size).toBe(0)
  })
})
