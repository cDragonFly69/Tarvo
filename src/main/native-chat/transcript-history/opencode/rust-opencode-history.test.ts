import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../../sqlite/sync-database'
import {
  readOpenCodeTranscriptPageViaWorker,
  readOpenCodeTranscriptSignalViaWorker
} from '../../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'
import {
  disposeRustMultiplexClient,
  getRustMultiplexClient
} from '../../../rust-runtime/rust-multiplex-client'
import {
  readOpenCodeTranscriptPageViaRust,
  readOpenCodeTranscriptSignalViaRust
} from './rust-opencode-history'
import { readOpenCodeNativeChatTranscriptFull } from './transcript-opencode'

const oneShotSpawn: PipedProcessSpawner = (spec) => spawnProcess(spec)

const tempDirs: string[] = []
const openDbs: Database.Database[] = []

afterEach(() => {
  disposeRustMultiplexClient()
  for (const db of openDbs) {
    db.close()
  }
  openDbs.length = 0
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
  tempDirs.length = 0
})

function createTempDb(): { db: Database.Database; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'tavro-rust-opencode-history-'))
  tempDirs.push(dir)
  const path = join(dir, 'opencode.db')
  const db = new Database(path)
  openDbs.push(db)
  return { db, path }
}

describe('rust-opencode-history real subprocess integration', () => {
  it('reads OpenCode v1 signal and full transcript through real tavro-rust binary', async () => {
    const { db, path } = createTempDb()
    db.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, session_id TEXT NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
      INSERT INTO session (id, directory) VALUES ('ses-rust', '/workspace/app');
      INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES
        ('m1', 'ses-rust', 1000, 1000, '{"role":"user"}'),
        ('m2', 'ses-rust', 2000, 2100, '{"role":"assistant","time":{"completed":2100}}');
      INSERT INTO part (id, message_id, session_id, time_updated, data) VALUES
        ('p1', 'm1', 'ses-rust', 1000, '{"type":"text","text":"ping"}'),
        ('p2', 'm2', 'ses-rust', 2050, '{"type":"reasoning","text":"think"}'),
        ('p3', 'm2', 'ses-rust', 2100, '{"type":"text","text":"pong"}');
    `)

    const signal = await readOpenCodeTranscriptSignalViaWorker({
      dbPath: path,
      sessionId: 'ses-rust'
    })
    expect(signal).toEqual({
      cwd: '/workspace/app',
      messageCount: 2,
      partCount: 3,
      maxMessageRowId: 2,
      maxPartTimeUpdated: 2100
    })

    const full = await readOpenCodeNativeChatTranscriptFull('ses-rust', {
      resolveDbPath: async () => path,
      readPage: readOpenCodeTranscriptPageViaWorker
    })
    expect('messages' in full).toBe(true)
    if ('messages' in full) {
      expect(full.messages).toMatchObject([
        { id: 'm1', role: 'user', blocks: [{ type: 'text', text: 'ping' }] },
        { id: 'm2:reasoning', role: 'reasoning', blocks: [{ type: 'text', text: 'think' }] },
        { id: 'm2', role: 'assistant', blocks: [{ type: 'text', text: 'pong' }] }
      ])
    }
  })

  it('aborts cleanly when signal is already aborted', async () => {
    const { db, path } = createTempDb()
    db.exec('CREATE TABLE session (id TEXT PRIMARY KEY);')
    const controller = new AbortController()
    controller.abort()
    await expect(
      readOpenCodeTranscriptSignalViaWorker({ dbPath: path, sessionId: 'x' }, controller.signal)
    ).rejects.toThrow()
  })
})

function createV2Db(): string {
  const { db, path } = createTempDb()
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT, title TEXT,
      time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
      seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL, type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (message_id, ordinal));
  `)
  db.prepare("INSERT INTO session_v2 VALUES (?, '/workspace/app', 'Title', 1, 10)").run('ses-v2')
  const message = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)')
  message.run('u1', 'ses-v2', 'user', 1, 1, 1, JSON.stringify({ text: 'hello' }))
  message.run('a1', 'ses-v2', 'assistant', 2, 2, 2, JSON.stringify({ content: [] }))
  message.run('i1', 'ses-v2', 'idle', 3, 3, 3, JSON.stringify({ outcome: 'succeeded' }))
  const part = db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, NULL, ?, ?, ?)')
  part.run(
    'a1',
    'ses-v2',
    0,
    'reasoning',
    2,
    2,
    JSON.stringify({ type: 'reasoning', text: 'think' })
  )
  part.run('a1', 'ses-v2', 1, 'text', 3, 3, JSON.stringify({ type: 'text', text: 'answer' }))
  return path
}

describe('resident OpenCode history multiplex path', () => {
  it('returns deep-equal signal, page, and error results to the one-shot path', async () => {
    const path = createV2Db()
    const signalArgs = { dbPath: path, sessionId: 'ses-v2' }
    const pageArgs = { dbPath: path, sessionId: 'ses-v2', limit: 10 }
    expect(await readOpenCodeTranscriptSignalViaRust(signalArgs)).toEqual(
      await readOpenCodeTranscriptSignalViaRust(signalArgs, undefined, oneShotSpawn)
    )
    expect(await readOpenCodeTranscriptPageViaRust(pageArgs)).toEqual(
      await readOpenCodeTranscriptPageViaRust(pageArgs, undefined, oneShotSpawn)
    )
    const missing = { dbPath: join(path, '..', 'missing.db'), sessionId: 'ses-v2' }
    const residentError = await readOpenCodeTranscriptSignalViaRust(missing).catch(
      (error: Error) => error.message
    )
    const oneShotError = await readOpenCodeTranscriptSignalViaRust(
      missing,
      undefined,
      oneShotSpawn
    ).catch((error: Error) => error.message)
    expect(residentError).toBe(oneShotError)
    expect(await readOpenCodeTranscriptSignalViaRust({ ...signalArgs, sessionId: 'absent' })).toBe(
      null
    )
  })

  it('reuses one resident process and cancels aborted reads without poisoning later calls', async () => {
    const path = createV2Db()
    const args = { dbPath: path, sessionId: 'ses-v2' }
    const preAborted = new AbortController()
    preAborted.abort(new Error('cancelled-before'))
    await expect(readOpenCodeTranscriptSignalViaRust(args, preAborted.signal)).rejects.toThrow(
      'cancelled-before'
    )
    expect(getRustMultiplexClient().pid).toBeNull()

    await readOpenCodeTranscriptSignalViaRust(args)
    const pid = getRustMultiplexClient().pid
    expect(typeof pid).toBe('number')
    await readOpenCodeTranscriptPageViaRust({ ...args, limit: 5 })
    await readOpenCodeTranscriptSignalViaRust(args)
    expect(getRustMultiplexClient().pid).toBe(pid)

    const controller = new AbortController()
    const aborted = readOpenCodeTranscriptPageViaRust({ ...args, limit: 10 }, controller.signal)
    controller.abort(new Error('cancelled-inflight'))
    await expect(aborted).rejects.toThrow('cancelled-inflight')
    await readOpenCodeTranscriptSignalViaRust(args)
    expect(getRustMultiplexClient().pendingRequestCount).toBe(0)
    expect(getRustMultiplexClient().pid).toBe(pid)
  })

  it('fails closed when the resident binary is missing', async () => {
    const path = createV2Db()
    const previous = process.env.TAVRO_RUST_RUNTIME_PATH
    disposeRustMultiplexClient()
    process.env.TAVRO_RUST_RUNTIME_PATH = '/nonexistent/path/to/tavro-rust'
    try {
      await expect(
        readOpenCodeTranscriptSignalViaRust({ dbPath: path, sessionId: 'ses-v2' })
      ).rejects.toThrow()
    } finally {
      if (previous === undefined) {
        delete process.env.TAVRO_RUST_RUNTIME_PATH
      } else {
        process.env.TAVRO_RUST_RUNTIME_PATH = previous
      }
      disposeRustMultiplexClient()
    }
  })
})
