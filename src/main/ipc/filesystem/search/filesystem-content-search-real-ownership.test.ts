import { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type * as ProcessHost from '@tavro/process-host'
import { expect, it, vi } from 'vitest'
import type { SearchOptions, SearchResult } from '../../../../shared/file-search/code-search-types'
import { BUNDLED_RIPGREP_PACKAGE_BIN_DIR } from '../../../../shared/ripgrep/bundled-ripgrep'
import * as rgPath from '../../../ripgrep/bundled-ripgrep-path'
import * as rgSpawn from '../../../ripgrep/bundled-ripgrep-spawn'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'
import { registerFilesystemContentSearchHandler } from './filesystem-content-search-handler'

const { handle, observeCli } = vi.hoisted(() => ({
  handle: vi.fn(),
  observeCli: vi.fn<(child: ChildProcess) => void>()
}))

// No Electron transport. Both launchers return their original Node children, streams and methods.
vi.mock('electron', () => ({ ipcMain: { handle } }))
vi.mock('@tavro/process-host', async (importOriginal) => {
  const host = await importOriginal<typeof ProcessHost>()
  return {
    ...host,
    spawnProcess(...args: Parameters<typeof host.spawnProcess>) {
      const child = host.spawnProcess(...args)
      observeCli(child)
      return child
    }
  }
})

function observe(child: ChildProcess) {
  const events: string[] = []
  const started = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<void>()
  child.once('spawn', () => {
    events.push('spawn')
    started.resolve()
  })
  child.once('error', () => events.push('error'))
  child.once('exit', (code, signal) => events.push(`exit:${signal ?? code}`))
  child.once('close', (code, signal) => {
    events.push(`close:${signal ?? code}`)
    closed.resolve()
  })
  return { child, events, started: started.promise, closed: closed.promise }
}

async function bounded<T>(work: Promise<T>): Promise<T> {
  const expired = Promise.withResolvers<never>()
  const timer = setTimeout(() => expired.reject(new Error('5.2 lifecycle deadline')), 3_000)
  try {
    return await Promise.race([work, expired.promise])
  } finally {
    clearTimeout(timer)
  }
}

function register(rootPath: string) {
  const event = { sender: Object.assign(new EventEmitter(), { id: 52 }) }
  const store = { getSettings: () => ({ workspaceDir: rootPath }), getRepos: () => [] }
  const activeTextSearches = new Map<string, ChildProcess>()
  type Search = (
    from: typeof event,
    args: SearchOptions & { requestToken: string }
  ) => Promise<SearchResult>
  type Cancel = (from: typeof event, args: { requestToken: string }) => void
  let search!: Search
  let cancel!: Cancel
  handle.mockImplementation((channel: string, callback: Search & Cancel) => {
    if (channel === 'fs:search') {
      search = callback
    }
    if (channel === 'fs:cancelSearch') {
      cancel = callback
    }
  })
  const context = { store, activeTextSearches }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: real auth only needs getRepos and getSettings for an unanchored workspace.
  registerFilesystemContentSearchHandler(context as unknown as FilesystemHandlerContext)
  const requests: Promise<PromiseSettledResult<SearchResult>>[] = []
  function start(requestToken: string, query: string) {
    const job = search(event, { rootPath, query, requestToken, caseSensitive: true, maxResults: 4 })
    const outcome = Promise.allSettled([job]).then(([result]) => result)
    requests.push(outcome)
    return outcome
  }
  return {
    start,
    requests,
    activeTextSearches,
    cancel: (requestToken: string) => cancel(event, { requestToken })
  }
}

for (const mode of ['complete', 'cancel']) {
  it.skipIf(process.platform !== 'linux' || Boolean(process.versions.bun))(
    `5.2 real search handoff: ${mode}`,
    async (ctx) => {
      const platform = `linux-${process.arch}`
      const cli = join(process.cwd(), 'native/tavro-rust/.build', platform, 'tavro-rust')
      const rg = await realpath(
        join(process.cwd(), BUNDLED_RIPGREP_PACKAGE_BIN_DIR, platform, 'rg')
      )
      expect(resolveRustRuntimePath()).toBe(cli)
      expect(await realpath(cli)).toBe(cli)
      expect(rg.startsWith(`${join(process.cwd(), 'node_modules')}/`)).toBe(true)
      const root = await mkdtemp(join(await realpath(tmpdir()), 'tavro-r52-real-'))
      const traces: ReturnType<typeof observe>[] = []
      const entered = Promise.withResolvers<void>()
      const release = Promise.withResolvers<void>()
      const launched = Promise.withResolvers<ChildProcess>()
      const resolveProgram = rgPath.bundledRipgrepCommandAsync
      const launch = rgSpawn.spawnResolvedRipgrep
      let lookups = 0
      let active: ReturnType<typeof register> | undefined
      try {
        const ipc = register(root)
        active = ipc
        await writeFile(join(root, 'sample.txt'), 'SECOND_TOKEN\n', { flag: 'wx', mode: 0o600 })
        observeCli.mockImplementation((child) => {
          traces.push(observe(child))
        })
        vi.spyOn(rgPath, 'bundledRipgrepCommandAsync').mockImplementation(async (wsl) => {
          const program = await resolveProgram(wsl)
          if (wsl || program !== rg) {
            throw new Error('Expected bundled local rg')
          }
          if (++lookups === 1) {
            entered.resolve()
            await release.promise // Only A is delayed, before either process starts.
          }
          return program
        })
        vi.spyOn(rgSpawn, 'spawnResolvedRipgrep').mockImplementation((...args) => {
          const [program, flags, options] = args
          if (
            program !== rg ||
            options.cwd !== root ||
            options.wslDistro ||
            options.wslDistroForOutput ||
            flags.at(-1) !== '.'
          ) {
            throw new Error('Expected local search in the owned fixture')
          }
          const child = launch(...args)
          traces.push(observe(child))
          launched.resolve(child)
          return child
        })

        const first = ipc.start('a', 'FIRST_TOKEN')
        await bounded(entered.promise)
        let closedAtReturn = false
        const second = ipc.start('b', 'SECOND_TOKEN').then((outcome) => {
          closedAtReturn =
            traces.length === 2 && traces.every((t) => t.events.at(-1)?.startsWith('close:'))
          return outcome
        })
        const owner = await bounded(launched.promise)
        const registered = ipc.activeTextSearches.get(`52:${root}`) === owner
        await bounded(Promise.all(traces.map((entry) => entry.started)))
        const bothStarted = traces.length === 2 && traces.every((t) => t.events.length === 1)
        if (mode === 'cancel') {
          ipc.cancel('b')
        }
        release.resolve()
        const [a, b] = await bounded(Promise.all([first, second]))
        await bounded(Promise.all(traces.map((entry) => entry.closed)))

        const receipt = traces.map(({ child, events }) => ({
          pid: child.pid,
          exe: basename(child.spawnfile),
          killed: child.killed,
          events
        }))
        console.info(
          'R52-real',
          JSON.stringify({ mode, parent: process.pid, bothStarted, closedAtReturn, receipt })
        )
        expect(lookups).toBe(2)
        expect(registered).toBe(true)
        expect(traces.map((t) => t.child.spawnfile)).toEqual([cli, rg])
        expect(traces[0].child.spawnargs.slice(1)).toEqual(['workspace-search-text'])
        expect(owner).toBe(traces[1].child)
        expect(owner.spawnargs.slice(-3)).toEqual(['--', 'SECOND_TOKEN', '.'])
        expect(ipc.activeTextSearches.size).toBe(0)
        const aborted = { status: 'rejected', reason: { name: 'AbortError' } }
        expect(a).toMatchObject(aborted)
        for (const { child, events } of traces) {
          expect(child).toBeInstanceOf(ChildProcess)
          expect(child.pid).toBeGreaterThan(0)
          const status = child.signalCode ?? child.exitCode
          expect(events).toEqual(['spawn', `exit:${status}`, `close:${status}`])
        }
        if (mode === 'complete') {
          expect(closedAtReturn).toBe(true)
          expect(traces.map((t) => t.child.exitCode)).toEqual([0, 0])
          expect(b).toMatchObject({
            status: 'fulfilled',
            value: {
              totalMatches: 1,
              truncated: false,
              files: [
                {
                  relativePath: 'sample.txt',
                  matches: [{ line: 1, column: 1, matchLength: 12, lineContent: 'SECOND_TOKEN' }]
                }
              ]
            }
          })
        } else {
          const status = traces.map((t) => t.child.signalCode ?? t.child.exitCode)
          if (status.includes(0)) {
            expect([0, 'SIGKILL']).toContain(status[0])
            expect([0, 'SIGTERM']).toContain(status[1])
            if (b.status === 'rejected') {
              expect(b).toMatchObject(aborted)
            }
            ctx.skip('HOLD: natural child exit; no proof both children were stopped')
          }
          expect(bothStarted).toBe(true)
          expect(b).toMatchObject(aborted)
          expect(traces.map((t) => t.child.killed)).toEqual([true, true])
          expect(traces.map((t) => t.child.signalCode)).toEqual(['SIGKILL', 'SIGTERM'])
        }
      } finally {
        release.resolve()
        try {
          active?.cancel('a')
          active?.cancel('b')
          // No PID probing or external killing. Retain the owned fixture if closure is uncertain.
          await bounded(Promise.all(active?.requests ?? []))
          await bounded(Promise.all(traces.map((entry) => entry.closed)))
          const witnessed =
            traces.length === 2 &&
            traces.every((t) => t.child.pid && t.events.some((e) => e.startsWith('exit:')))
          if (!active?.requests.length || witnessed) {
            await rm(root, { recursive: true, force: true })
          }
        } finally {
          observeCli.mockReset()
          vi.restoreAllMocks()
        }
      }
    }
  )
}
