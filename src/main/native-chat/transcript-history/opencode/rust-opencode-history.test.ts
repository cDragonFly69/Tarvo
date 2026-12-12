import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../../sqlite/sync-database'
import {
  readOpenCodeTranscriptPageViaWorker,
  readOpenCodeTranscriptSignalViaWorker
} from '../../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'
import { readOpenCodeNativeChatTranscriptFull } from './transcript-opencode'

const tempDirs: string[] = []
const openDbs: Database.Database[] = []

afterEach(() => {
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
