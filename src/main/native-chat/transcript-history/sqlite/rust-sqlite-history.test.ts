import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import SyncDatabase from '../../../sqlite/sync-database'
import { hasHermesSession, readHermesChatTranscript } from '../hermes/transcript-hermes-sqlite'
import {
  readOpenCodeTranscriptPage,
  readOpenCodeTranscriptSignal
} from '../opencode/transcript-opencode-sqlite-query'
import {
  hasHermesSessionViaRust,
  readHermesHistoryViaRust,
  readOpenCodePageViaRust,
  readOpenCodeSignalViaRust
} from './rust-sqlite-history'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('rust-sqlite-history parity (Hermes, OpenCode v1/v2, ZCode)', () => {
  it('matches legacy TS Hermes transcript reader on compression lineage, rewind, multimodal, and tool calls', async () => {
    const dir = makeTempDir('tavro-rust-hermes-parity-')
    const dbPath = join(dir, 'state.db')
    const db = new SyncDatabase(dbPath)
    db.exec(`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY, parent_session_id TEXT, started_at REAL NOT NULL,
        source TEXT, session_key TEXT, model TEXT, model_config TEXT, cwd TEXT,
        title TEXT, ended_at REAL, end_reason TEXT, last_activity_at REAL,
        hidden INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, transcript_revision INTEGER DEFAULT 0
      );
      CREATE TABLE messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL,
        content TEXT, tool_calls TEXT, tool_call_id TEXT, reasoning TEXT, timestamp REAL NOT NULL,
        active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0, display_order INTEGER, message_uid TEXT
      );
      INSERT INTO sessions (id, parent_session_id, started_at, end_reason) VALUES ('s1', NULL, 100, 'compression');
      INSERT INTO sessions (id, parent_session_id, started_at) VALUES ('s2', 's1', 200);
      INSERT INTO messages (session_id, role, content, timestamp, active, compacted, display_order, message_uid)
        VALUES ('s1', 'user', char(0) || 'json:[{"type":"text","text":"hello"},{"type":"image_url","image_url":{"url":"data:image/png;base64,AAA"}}]', 101, 1, 0, 1, 'u1');
      INSERT INTO messages (session_id, role, content, timestamp, active, compacted, display_order, message_uid)
        VALUES ('s1', 'assistant', 'rewound', 102, 0, 0, 2, 'u2');
      INSERT INTO messages (session_id, role, content, reasoning, tool_calls, timestamp, active, compacted, display_order, message_uid)
        VALUES ('s2', 'assistant', 'done', 'plan', '[{"id":"c1","function":{"name":"ls","arguments":"{\\"path\\":\\".\\"}"}}]', 201, 1, 0, 3, 'u3');
      INSERT INTO messages (session_id, role, content, tool_call_id, timestamp, active, compacted, display_order, message_uid)
        VALUES ('s2', 'tool', 'file.txt', 'c1', 202, 1, 0, 4, 'u4');
    `)
    db.close()

    const legacyExists = hasHermesSession({ dbPath, sessionId: 's1' })
    const rustExists = await hasHermesSessionViaRust({ dbPath, sessionId: 's1' })
    expect(rustExists.exists).toBe(legacyExists)

    const legacyHistory = readHermesChatTranscript({ dbPath, sessionId: 's1' })
    const rustHistory = await readHermesHistoryViaRust({ dbPath, sessionId: 's1' })
    expect(rustHistory).toEqual(legacyHistory)
  })

  it('matches legacy TS OpenCode v1 & ZCode signal and paginated reads', async () => {
    const dir = makeTempDir('tavro-rust-opencode-v1-')
    const dbPath = join(dir, 'opencode.db')
    const db = new SyncDatabase(dbPath)
    db.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, sequence INTEGER, time_created REAL, time_updated INTEGER, data TEXT);
      CREATE TABLE part (id TEXT PRIMARY KEY, session_id TEXT, message_id TEXT, sequence INTEGER, time_created REAL, time_updated INTEGER, data TEXT);
      INSERT INTO session (id, directory) VALUES ('oc1', '/repo/oc');
      INSERT INTO message (id, session_id, sequence, time_created, time_updated, data)
        VALUES ('m1', 'oc1', 1, 1000, 1001, '{"role":"user"}');
      INSERT INTO part (id, session_id, message_id, sequence, time_created, time_updated, data)
        VALUES ('p1', 'oc1', 'm1', 1, 1000, 1002, '{"type":"text","text":"hi"}');
      INSERT INTO message (id, session_id, sequence, time_created, time_updated, data)
        VALUES ('m-hidden', 'oc1', 2, 1500, 1501, '{"role":"user","semantics":{"transcriptVisibility":"hidden"}}');
      INSERT INTO message (id, session_id, sequence, time_created, time_updated, data)
        VALUES ('m2', 'oc1', 3, 2000, 2001, '{"role":"assistant","time":{"completed":2005},"finish":"stop"}');
      INSERT INTO part (id, session_id, message_id, sequence, time_created, time_updated, data)
        VALUES ('p2', 'oc1', 'm2', 1, 2000, 2002, '{"type":"reasoning","text":"think"}');
      INSERT INTO part (id, session_id, message_id, sequence, time_created, time_updated, data)
        VALUES ('p3', 'oc1', 'm2', 2, 2001, 2003, '{"type":"text","text":"answer"}');
    `)
    db.close()

    for (const agent of [undefined, 'zcode'] as const) {
      const legacySig = readOpenCodeTranscriptSignal(dbPath, 'oc1', agent)
      const rustSig = await readOpenCodeSignalViaRust({ dbPath, sessionId: 'oc1', agent })
      expect(rustSig).toEqual(legacySig)

      const legacyPage = readOpenCodeTranscriptPage({ dbPath, sessionId: 'oc1', limit: 1, agent })
      const rustPage = await readOpenCodePageViaRust({ dbPath, sessionId: 'oc1', limit: 1, agent })
      expect(rustPage).toEqual(legacyPage)
    }

    await expect(
      readOpenCodePageViaRust({
        dbPath,
        sessionId: 'oc1',
        limit: 10,
        beforeMessageRowId: 99999,
        agent: 'zcode'
      })
    ).rejects.toThrow(/pagination cursor was removed/)
  })

  it('matches legacy TS OpenCode v2 signal and page reads (including session_part and AbortSignal)', async () => {
    const dir = makeTempDir('tavro-rust-opencode-v2-')
    const dbPath = join(dir, 'opencode2.db')
    const db = new SyncDatabase(dbPath)
    db.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, data TEXT, time_created REAL, time_updated INTEGER);
      CREATE TABLE session_part (id TEXT PRIMARY KEY, session_id TEXT, message_id TEXT, ordinal INTEGER, data TEXT, time_updated INTEGER);
      INSERT INTO session_v2 (id, directory) VALUES ('s2', '/repo/oc2');
      INSERT INTO session_message (id, session_id, type, seq, data, time_created, time_updated)
        VALUES ('u1', 's2', 'user', 1, '{"text":"hello v2"}', 1000, 1001);
      INSERT INTO session_message (id, session_id, type, seq, data, time_created, time_updated)
        VALUES ('a1', 's2', 'assistant', 2, '{"content":[]}', 2000, 2001);
      INSERT INTO session_part (id, session_id, message_id, ordinal, data, time_updated)
        VALUES ('sp1', 's2', 'a1', 0, '{"type":"text","text":"part reply"}', 2002);
      INSERT INTO session_message (id, session_id, type, seq, data, time_created, time_updated)
        VALUES ('i1', 's2', 'idle', 3, '{"outcome":"succeeded"}', 3000, 3001);
    `)
    db.close()

    const legacySig = readOpenCodeTranscriptSignal(dbPath, 's2')
    const rustSig = await readOpenCodeSignalViaRust({ dbPath, sessionId: 's2' })
    expect(rustSig).toEqual(legacySig)

    const legacyPage = readOpenCodeTranscriptPage({ dbPath, sessionId: 's2', limit: 10 })
    const rustPage = await readOpenCodePageViaRust({ dbPath, sessionId: 's2', limit: 10 })
    expect(rustPage).toEqual(legacyPage)

    const controller = new AbortController()
    controller.abort(new Error('sqlite-cancelled'))
    await expect(
      readOpenCodeSignalViaRust({ dbPath, sessionId: 's2' }, controller.signal)
    ).rejects.toThrow(/sqlite-cancelled/)
  })
})
