import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { createRustWatcherOpsClient } from './rust-watcher-ops-client'

function createFakeWatcherChild(
  responder: (req: Record<string, unknown>) => Record<string, unknown>
): ChildProcessByStdio<Writable, Readable, Readable> {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test double implements the ChildProcessByStdio surface consumed by RustNdjsonWorker.
  const child = new EventEmitter() as unknown as ChildProcessByStdio<Writable, Readable, Readable>
  Object.assign(child, {
    stdin,
    stdout,
    stderr,
    killed: false,
    exitCode: null,
    kill: () => {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test double updates its own mutable killed flag.
      ;(child as unknown as { killed: boolean }).killed = true
      return true
    }
  })

  let buffer = ''
  stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    let idx = buffer.indexOf('\n')
    while (idx !== -1) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (line.length > 0) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test double parses NDJSON object written by client.
        const req = JSON.parse(line) as Record<string, unknown>
        stdout.write(`${JSON.stringify(responder(req))}\n`)
      }
      idx = buffer.indexOf('\n')
    }
  })

  return child
}

describe('RustWatcherOpsClient', () => {
  it('prepares subscriptions, events, and drop_subscription over NDJSON', async () => {
    const child = createFakeWatcherChild((req) => {
      switch (req.op) {
        case 'prepare_subscription':
          return {
            ok: true,
            watchRoot: '/private/tmp/repo',
            opts: { ignorePaths: ['/Users/dev/Library'] }
          }
        case 'prepare_events':
          return {
            ok: true,
            overflow: false,
            events: [{ type: 'create', path: '/Users/dev/repo/a.ts', isDirectory: false }]
          }
        case 'drop_subscription':
          return { ok: true }
        default:
          return { ok: false, error: 'unexpected op' }
      }
    })

    const { RustNdjsonWorker } = await import('../../../rust-runtime/rust-ndjson-worker')
    const worker = new RustNdjsonWorker<
      Record<string, unknown>,
      { ok?: boolean; watchRoot?: string; overflow?: boolean; events?: unknown[] }
    >({
      subcommand: 'workspace-watcher-ops',
      executable: '/fake/tavro-rust',
      spawn: () => child
    })

    const sub = await worker.request({
      op: 'prepare_subscription',
      subscriptionId: 1,
      requestedRoot: '/Users/dev/repo',
      opts: {}
    })
    expect(sub.watchRoot).toBe('/private/tmp/repo')

    const prepared = await worker.request({
      op: 'prepare_events',
      subscriptionId: 1,
      events: [{ type: 'create', path: '/private/tmp/repo/a.ts' }],
      includeDirectoryMetadata: true
    })
    expect(prepared.overflow).toBe(false)
    expect(prepared.events).toHaveLength(1)

    const dropped = await worker.request({ op: 'drop_subscription', subscriptionId: 1 })
    expect(dropped.ok).toBe(true)

    worker.dispose()
  })

  it('rejects cleanly when the Rust runtime binary is missing', async () => {
    const client = createRustWatcherOpsClient('/nonexistent/tavro-rust-binary')
    await expect(
      client.prepareEvents({
        events: [{ type: 'create', path: '/tmp/a.txt' }],
        includeDirectoryMetadata: true
      })
    ).rejects.toThrow()
    client.dispose()
  })
})

const rustBinary =
  process.env.TAVRO_RUST_RUNTIME_PATH?.trim() ||
  join(
    process.cwd(),
    'native/tavro-rust/.build',
    `${process.platform}-${process.arch}`,
    process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
  )
const hasRustBinary = existsSync(rustBinary)

describe.runIf(hasRustBinary)('RustWatcherOpsClient real tavro-rust E2E', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('prepares subscriptions, stats directories, rewrites symlinked roots, and handles overflow', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tavro-rust-watcher-e2e-'))
    tempDirs.push(root)

    const realDir = join(root, 'real-repo')
    const subDir = join(realDir, 'sub')
    const filePath = join(realDir, 'file.txt')
    mkdirSync(subDir, { recursive: true })
    writeFileSync(filePath, 'hello')

    const linkRoot = join(root, 'link-repo')
    symlinkSync(realDir, linkRoot)

    const client = createRustWatcherOpsClient(rustBinary)
    try {
      const sub = await client.prepareSubscription({
        subscriptionId: 7,
        requestedRoot: linkRoot,
        opts: {},
        ignoreDirs: ['node_modules', '.git']
      })
      expect(sub.watchRoot).not.toBe('')

      const prepared = await client.prepareEvents({
        subscriptionId: 7,
        events: [
          { type: 'create', path: join(sub.watchRoot, 'sub') },
          { type: 'update', path: join(sub.watchRoot, 'file.txt') },
          { type: 'delete', path: join(sub.watchRoot, 'gone.txt') }
        ],
        includeDirectoryMetadata: true,
        maxEventsPerBatch: 10
      })
      expect(prepared.overflow).toBe(false)
      expect(prepared.events).toEqual([
        { type: 'create', path: join(linkRoot, 'sub'), isDirectory: true },
        { type: 'update', path: join(linkRoot, 'file.txt'), isDirectory: false },
        { type: 'delete', path: join(linkRoot, 'gone.txt') }
      ])

      const overflowed = await client.prepareEvents({
        subscriptionId: 7,
        events: [
          { type: 'create', path: join(sub.watchRoot, 'a') },
          { type: 'create', path: join(sub.watchRoot, 'b') }
        ],
        includeDirectoryMetadata: true,
        maxEventsPerBatch: 1
      })
      expect(overflowed.overflow).toBe(true)
      expect(overflowed.events).toEqual([])

      const identity = await client.directoryIdentity(realDir)
      expect(identity).toMatch(/^\d+:\d+$/)

      await client.dropSubscription(7)
    } finally {
      client.dispose()
    }
  })
})
