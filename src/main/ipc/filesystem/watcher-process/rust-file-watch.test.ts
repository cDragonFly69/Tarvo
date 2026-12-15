import { spawnProcess } from '@tavro/process-host'
import { execFile } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { WATCHER_IGNORE_DIRS } from '../../../../shared/file-watch/watcher-ignore-dirs'
import { buildParcelWatcherIgnoreOptions } from '../watchers/filesystem-watcher-ignore'
import type { WatcherToHostMessage, WatcherProcessEvent } from './parcel-watcher-process-protocol'
import { WatcherProcessFailure } from './parcel-watcher-process-failure'
import { WatcherProcessSupervisor } from './supervision/parcel-watcher-process-supervisor'

const execFileAsync = promisify(execFile)
const rustBinary =
  process.env.TAVRO_RUST_RUNTIME_PATH?.trim() ||
  join(
    process.cwd(),
    'native/tavro-rust/.build',
    `${process.platform}-${process.arch}`,
    process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
  )
const hasRustBinary = existsSync(rustBinary)

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`timed out waiting for ${label}`)
}

function createCollector() {
  const events: WatcherProcessEvent[] = []
  let overflowCount = 0
  let terminalError: Error | null = null
  return {
    events,
    get overflowCount() {
      return overflowCount
    },
    get terminalError() {
      return terminalError
    },
    onEvent(error: Error | null, incoming: WatcherProcessEvent[]): void {
      if (error) {
        terminalError = error
      } else {
        events.push(...incoming)
      }
    },
    onOverflow(): void {
      overflowCount++
    },
    has(type: WatcherProcessEvent['type'], path: string, from = 0): boolean {
      return events.slice(from).some((event) => event.type === type && event.path === path)
    }
  }
}

type RawWatcherClient = {
  child: ReturnType<typeof spawnProcess>
  messages: WatcherToHostMessage[]
  send(message: unknown): void
  closeStdin(): void
  waitFor(
    predicate: (message: WatcherToHostMessage) => boolean,
    label: string,
    timeoutMs?: number
  ): Promise<WatcherToHostMessage>
  waitExit(timeoutMs?: number): Promise<{ code: number | null; signal: NodeJS.Signals | null }>
}

function createRawWatcherClient(
  executable = rustBinary,
  launch?: { program: string; args: readonly string[] }
): RawWatcherClient {
  const child = spawnProcess({
    program: launch?.program ?? executable,
    args: launch?.args ?? ['workspace-file-watch'],
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const messages: WatcherToHostMessage[] = []
  let buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index !== -1) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line.length > 0) {
        messages.push(JSON.parse(line) as WatcherToHostMessage)
      }
      index = buffer.indexOf('\n')
    }
  })
  child.stderr.resume()
  let exitResult: { code: number | null; signal: NodeJS.Signals | null } | null = null
  const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve) => {
      child.once('exit', (code, signal) => {
        exitResult = { code, signal }
        resolve(exitResult)
      })
    }
  )
  return {
    child,
    messages,
    send(message): void {
      child.stdin.write(`${JSON.stringify(message)}\n`, 'utf8')
    },
    closeStdin(): void {
      child.stdin.end()
    },
    waitFor(predicate, label, timeoutMs = 5_000): Promise<WatcherToHostMessage> {
      return new Promise((resolve, reject) => {
        const started = Date.now()
        const timer = setInterval(() => {
          const found = messages.find(predicate)
          if (found) {
            clearInterval(timer)
            resolve(found)
          } else if (Date.now() - started > timeoutMs) {
            clearInterval(timer)
            reject(new Error(`timed out waiting for ${label}; got ${messages.length} messages`))
          }
        }, 10)
      })
    },
    waitExit(timeoutMs = 5_000): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
      if (exitResult) {
        return Promise.resolve(exitResult)
      }
      return Promise.race([
        exitPromise,
        new Promise<never>((_resolve, reject) => {
          setTimeout(() => reject(new Error('timed out waiting for watcher exit')), timeoutMs)
        })
      ])
    }
  }
}

const roots: string[] = []
const supervisors: WatcherProcessSupervisor[] = []
const clients: RawWatcherClient[] = []

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'tavro-rust-file-watch-'))
  roots.push(root)
  return root
}

function trackSupervisor(supervisor: WatcherProcessSupervisor): WatcherProcessSupervisor {
  supervisors.push(supervisor)
  return supervisor
}

function trackClient(client: RawWatcherClient): RawWatcherClient {
  clients.push(client)
  return client
}

afterEach(async () => {
  for (const client of clients.splice(0)) {
    try {
      client.closeStdin()
    } catch {
      // The process may already be gone.
    }
    if (client.child.exitCode === null) {
      try {
        client.child.kill('SIGKILL')
      } catch {
        // Already exited.
      }
    }
  }
  for (const supervisor of supervisors.splice(0)) {
    await supervisor.disposeAndWait().catch(() => undefined)
  }
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe.runIf(hasRustBinary)('tavro-rust workspace-file-watch real binary E2E', () => {
  it('declares workspace.file-watch while retaining all existing capabilities', async () => {
    const { stdout } = await execFileAsync(rustBinary, ['capabilities'])
    const parsed = JSON.parse(stdout) as { implemented: string[] }
    expect(parsed.implemented).toContain('workspace.file-watch')
    expect(parsed.implemented).toContain('models.ccswitch-bridge')
    expect(parsed.implemented).toContain('runtime.multiplex')
    expect(parsed.implemented).toContain('workspace.watcher-ops')
    expect(parsed.implemented).toContain('desktop.updater-verify')
    expect(parsed.implemented).toContain('runtime.terminal-daemon')
    expect(parsed.implemented).toContain('desktop.startup-handshake')
    expect(parsed.implemented).toContain('session.domain-list')
    expect(parsed.implemented).toHaveLength(109)
    expect(new Set(parsed.implemented).size).toBe(109)
  })

  it('delivers create, update, rename, delete, nested, and ignores excluded paths', async () => {
    const root = tempRoot()
    mkdirSync(join(root, 'src'))
    const ignoredDir = join(root, 'custom-ignored')
    const privateDir = join(root, 'private')
    mkdirSync(ignoredDir)
    mkdirSync(privateDir)
    const supervisor = trackSupervisor(
      new WatcherProcessSupervisor({ entryPath: rustBinary, useInProcessVitestFallback: false })
    )
    const collector = createCollector()
    const subscription = await supervisor.subscribe(
      root,
      (error, events) => collector.onEvent(error, events),
      {
        ...buildParcelWatcherIgnoreOptions([...WATCHER_IGNORE_DIRS, 'custom-ignored']),
        ignorePaths: [privateDir]
      },
      {
        delivery: { includeDirectoryMetadata: true, maxEventsPerBatch: 5_000 },
        onOverflow: () => collector.onOverflow()
      }
    )
    try {
      const fileA = join(root, 'a.txt')
      writeFileSync(fileA, 'one')
      await waitFor(() => collector.has('create', fileA), 'create a.txt')
      expect(collector.events.find((event) => event.path === fileA)?.isDirectory).toBe(false)

      let mark = collector.events.length
      writeFileSync(fileA, 'two longer')
      await waitFor(() => collector.has('update', fileA, mark), 'update a.txt')

      const fileB = join(root, 'b.txt')
      mark = collector.events.length
      renameSync(fileA, fileB)
      await waitFor(
        () => collector.has('delete', fileA, mark) && collector.has('create', fileB, mark),
        'rename a.txt -> b.txt'
      )

      mark = collector.events.length
      unlinkSync(fileB)
      await waitFor(() => collector.has('delete', fileB, mark), 'delete b.txt')

      const nestedFile = join(root, 'src', 'nested.ts')
      mark = collector.events.length
      writeFileSync(nestedFile, 'nested')
      await waitFor(() => collector.has('create', nestedFile, mark), 'nested create')
      mark = collector.events.length
      writeFileSync(nestedFile, 'nested changed')
      await waitFor(() => collector.has('update', nestedFile, mark), 'nested update')

      const ignoredFile = join(root, 'node_modules', 'x.ts')
      mkdirSync(join(root, 'node_modules'))
      writeFileSync(ignoredFile, 'ignored')
      writeFileSync(join(root, 'custom-ignored', 'y.ts'), 'ignored')
      writeFileSync(join(privateDir, 'z.ts'), 'ignored')
      mkdirSync(join(root, '.git'))
      writeFileSync(join(root, '.git', 'config'), 'ignored')
      const sentinel = join(root, 'sentinel.txt')
      mark = collector.events.length
      writeFileSync(sentinel, 'sentinel')
      await waitFor(() => collector.has('create', sentinel, mark), 'ignored sentinel')
      await new Promise((resolve) => setTimeout(resolve, 200))
      const leaked = collector.events
        .slice(mark)
        .some(
          (event) =>
            event.path.includes(`${join(root, 'node_modules')}`) ||
            event.path.includes(`${join(root, 'custom-ignored')}`) ||
            event.path.includes(`${join(root, 'private')}`) ||
            event.path.includes(`${join(root, '.git')}`)
        )
      expect(leaked).toBe(false)
      expect(collector.terminalError).toBeNull()
    } finally {
      await subscription.unsubscribe()
    }
  })

  it('supports shallow include subscriptions for individual metadata files', async () => {
    const root = tempRoot()
    const supervisor = trackSupervisor(
      new WatcherProcessSupervisor({ entryPath: rustBinary, useInProcessVitestFallback: false })
    )
    const collector = createCollector()
    const subscription = await supervisor.subscribe(
      root,
      (error, events) => collector.onEvent(error, events),
      { mode: 'shallow', include: ['HEAD', 'missing.txt'] },
      { delivery: { maxEventsPerBatch: 100 } }
    )
    try {
      const head = join(root, 'HEAD')
      writeFileSync(head, 'ref: main')
      await waitFor(() => collector.has('update', head), 'shallow HEAD update')
      let mark = collector.events.length
      const missing = join(root, 'missing.txt')
      writeFileSync(missing, 'created')
      await waitFor(() => collector.has('update', missing, mark), 'shallow missing.txt update')
      mark = collector.events.length
      writeFileSync(missing, 'changed again')
      await waitFor(
        () => collector.has('update', missing, mark),
        'shallow missing.txt second update'
      )
      expect(collector.terminalError).toBeNull()
    } finally {
      await subscription.unsubscribe()
    }
  })

  it('coalesces event storms into a bounded overflow and keeps watching afterwards', async () => {
    const root = tempRoot()
    const supervisor = trackSupervisor(
      new WatcherProcessSupervisor({ entryPath: rustBinary, useInProcessVitestFallback: false })
    )
    const collector = createCollector()
    const subscription = await supervisor.subscribe(
      root,
      (error, events) => collector.onEvent(error, events),
      {},
      {
        delivery: { includeDirectoryMetadata: true, maxEventsPerBatch: 4 },
        onOverflow: () => collector.onOverflow()
      }
    )
    try {
      for (let index = 0; index < 80; index++) {
        writeFileSync(join(root, `storm-${index}.txt`), 'x')
      }
      await waitFor(() => collector.overflowCount > 0, 'bounded overflow')
      await new Promise((resolve) => setTimeout(resolve, 250))
      collector.events.length = 0
      const sentinel = join(root, 'after-storm.txt')
      writeFileSync(sentinel, 'after')
      await waitFor(() => collector.has('create', sentinel), 'post-overflow delivery')
      expect(collector.terminalError).toBeNull()
    } finally {
      await subscription.unsubscribe()
    }
  })

  it('bounds subscription count and exits cleanly on stdin close with no orphan', async () => {
    const root = tempRoot()
    const client = trackClient(createRawWatcherClient())
    for (let id = 1; id <= 65; id++) {
      client.send({
        op: 'subscribe',
        id,
        dir: root,
        opts: { mode: 'shallow', include: [] },
        delivery: {}
      })
    }
    const failed = await client.waitFor(
      (message) => message.op === 'subscribe-failed' && message.id === 65,
      'subscription limit failure'
    )
    if (failed.op !== 'subscribe-failed') {
      throw new Error(`expected subscribe-failed, got ${failed.op}`)
    }
    expect(failed.message).toContain('limit reached')
    expect(client.messages.filter((message) => message.op === 'subscribed').length).toBe(64)
    const pid = client.child.pid
    client.closeStdin()
    const exit = await client.waitExit()
    expect(exit).toEqual({ code: 0, signal: null })
    if (pid && process.platform !== 'win32') {
      await waitFor(() => {
        try {
          process.kill(pid, 0)
          return false
        } catch {
          return true
        }
      }, 'watcher process exit')
    }
  })

  it('gracefully releases an active recursive watch when stdin closes', async () => {
    const root = tempRoot()
    writeFileSync(join(root, 'seed.txt'), 'seed')
    const client = trackClient(createRawWatcherClient())
    client.send({
      op: 'subscribe',
      id: 1,
      dir: root,
      opts: {},
      delivery: { includeDirectoryMetadata: true, maxEventsPerBatch: 100 }
    })
    await client.waitFor((message) => message.op === 'subscribed' && message.id === 1, 'subscribed')
    writeFileSync(join(root, 'live.txt'), 'live')
    await client.waitFor(
      (message) =>
        message.op === 'events' &&
        message.id === 1 &&
        message.events.some((event) => event.path === join(root, 'live.txt')),
      'event before stdin close'
    )
    const pid = client.child.pid
    client.closeStdin()
    const exit = await client.waitExit()
    expect(exit).toEqual({ code: 0, signal: null })
    if (pid && process.platform !== 'win32') {
      await waitFor(() => {
        try {
          process.kill(pid, 0)
          return false
        } catch {
          return true
        }
      }, 'watcher process exit')
    }
  })

  it('fails explicitly when the Rust watcher binary is missing without Parcel fallback', async () => {
    const root = tempRoot()
    const missing = join(root, 'missing-tavro-rust')
    expect(existsSync(missing)).toBe(false)
    const supervisor = trackSupervisor(new WatcherProcessSupervisor({ entryPath: missing }))
    let failure: unknown
    try {
      await supervisor.subscribe(root, () => undefined, {}, {})
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(WatcherProcessFailure)
    expect(failure).toMatchObject({ code: 'entry_missing' })
    supervisor.dispose()
  })

  it('rejects directory and non-executable watcher entry paths with entry_missing', async () => {
    const root = tempRoot()
    const directoryEntry = join(root, 'not-a-binary')
    mkdirSync(directoryEntry)
    const nonExecutableEntry = join(root, 'non-executable-tavro-rust')
    writeFileSync(nonExecutableEntry, '#!/bin/sh\nexit 0\n', { mode: 0o644 })
    for (const entryPath of [directoryEntry, nonExecutableEntry]) {
      const supervisor = trackSupervisor(new WatcherProcessSupervisor({ entryPath }))
      let failure: unknown
      try {
        await supervisor.subscribe(root, () => undefined, {}, {})
      } catch (error) {
        failure = error
      }
      expect(failure).toBeInstanceOf(WatcherProcessFailure)
      expect(failure).toMatchObject({ code: 'entry_missing' })
      supervisor.dispose()
    }
  })

  it.skipIf(process.platform === 'win32')(
    'reports an explicit subscribe failure when the FD budget cannot be satisfied',
    async () => {
      const root = tempRoot()
      const client = trackClient(
        createRawWatcherClient(rustBinary, {
          program: '/bin/sh',
          args: ['-c', 'ulimit -n 16; exec "$0" workspace-file-watch', rustBinary]
        })
      )
      client.send({ op: 'subscribe', id: 1, dir: root, opts: {}, delivery: {} })
      const failed = await client.waitFor(
        (message) => message.op === 'subscribe-failed' && message.id === 1,
        'fd budget subscribe failure'
      )
      if (failed.op !== 'subscribe-failed') {
        throw new Error(`expected subscribe-failed, got ${failed.op}`)
      }
      expect(failed.message).toContain('budget')
      const pid = client.child.pid
      client.closeStdin()
      const exit = await client.waitExit()
      expect(exit).toEqual({ code: 0, signal: null })
      if (pid) {
        await waitFor(() => {
          try {
            process.kill(pid, 0)
            return false
          } catch {
            return true
          }
        }, 'watcher process exit')
      }
    }
  )
})
