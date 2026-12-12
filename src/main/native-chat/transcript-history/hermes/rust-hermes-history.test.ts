import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { describe, expect, it } from 'vitest'
import SyncDatabase from '../../../sqlite/sync-database'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import { hasHermesSessionViaRust, readHermesChatTranscriptViaRust } from './rust-hermes-history'
import { hasHermesSession, readHermesChatTranscript } from './transcript-hermes-sqlite'

function mockSpawner(responseLine: string): PipedProcessSpawner {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Minimal EventEmitter/PassThrough test double implements the child-process surface used by readHermesChatTranscriptViaRust.
  return (() => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Augments EventEmitter test double with stdio streams and kill stub.
    const child = new EventEmitter() as EventEmitter & {
      stdin: PassThrough
      stdout: PassThrough
      stderr: PassThrough
      killed: boolean
      kill: () => boolean
    }
    child.stdin = new PassThrough()
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    child.killed = false
    child.kill = () => {
      child.killed = true
      child.emit('close', null, 'SIGTERM')
      return true
    }
    child.stdin.on('finish', () => {
      child.stdout.end(`${responseLine}\n`)
      child.emit('close', 0, null)
    })
    return child
  }) as unknown as PipedProcessSpawner
}

function hasRustRuntime(): boolean {
  if (process.env.TAVRO_RUST_RUNTIME_PATH) {
    return true
  }
  try {
    return Boolean(resolveRustRuntimePath())
  } catch {
    return false
  }
}

describe('rust-hermes-history', () => {
  it('decodes hermesHistory and hermesExists responses from Rust protocol', async () => {
    const messages = await readHermesChatTranscriptViaRust(
      { dbPath: '/tmp/state.db', sessionId: 's1' },
      undefined,
      mockSpawner(
        JSON.stringify({
          kind: 'hermesHistory',
          messages: [
            {
              id: 's1:1',
              role: 'user',
              blocks: [{ type: 'text', text: 'hi' }],
              timestamp: 1000,
              source: 'transcript'
            }
          ]
        })
      )
    )
    expect(messages).toHaveLength(1)
    expect(messages?.[0]?.id).toBe('s1:1')

    const exists = await hasHermesSessionViaRust(
      { dbPath: '/tmp/state.db', sessionId: 's1' },
      undefined,
      mockSpawner(JSON.stringify({ kind: 'hermesExists', exists: true }))
    )
    expect(exists).toBe(true)
  })

  it('propagates hermesError from Rust protocol', async () => {
    await expect(
      readHermesChatTranscriptViaRust(
        { dbPath: '/tmp/missing.db', sessionId: 's1' },
        undefined,
        mockSpawner(JSON.stringify({ kind: 'hermesError', message: 'Database file not found' }))
      )
    ).rejects.toThrow('Database file not found')
  })

  it.skipIf(!hasRustRuntime())(
    'matches TypeScript readHermesChatTranscript and hasHermesSession on real SQLite',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'tavro-hermes-parity-'))
      const dbPath = join(dir, 'state.db')
      try {
        const db = new SyncDatabase(dbPath)
        db.exec(`
          CREATE TABLE state_meta (key TEXT PRIMARY KEY, value TEXT);
          CREATE TABLE sessions (
            id TEXT PRIMARY KEY,
            parent_session_id TEXT,
            started_at REAL NOT NULL,
            source TEXT,
            session_key TEXT,
            model TEXT,
            model_config TEXT,
            cwd TEXT,
            title TEXT,
            ended_at REAL,
            end_reason TEXT,
            last_activity_at REAL,
            hidden INTEGER DEFAULT 0,
            archived INTEGER DEFAULT 0,
            transcript_revision INTEGER DEFAULT 0
          );
          CREATE TABLE messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT,
            tool_calls TEXT,
            tool_call_id TEXT,
            reasoning TEXT,
            reasoning_content TEXT,
            timestamp REAL NOT NULL,
            active INTEGER DEFAULT 1,
            compacted INTEGER DEFAULT 0,
            display_order INTEGER,
            message_uid TEXT,
            display_metadata TEXT
          );
          INSERT INTO sessions (id, parent_session_id, started_at, end_reason, hidden, archived) VALUES
            ('s-old', NULL, 50, 'session_reset', 0, 0),
            ('s-1', 's-old', 100, 'compression', 0, 0),
            ('s-2', 's-1', 200, NULL, 0, 0),
            ('s-hidden', NULL, 300, NULL, 1, 0);
          INSERT INTO state_meta (key, value) VALUES
            ('gateway.local_policy.v1:owner-1', '{"session_id":"owner-1","lineage":["s-old","s-1"]}');
          INSERT INTO messages (session_id, role, content, tool_calls, tool_call_id, reasoning, timestamp, active, compacted, display_order, message_uid, display_metadata) VALUES
            ('s-1', 'user', 'model-only', NULL, NULL, NULL, 100.5, 1, 0, 0, 'u0', '{"model_only":true}'),
            ('s-1', 'user', 'rewound', NULL, NULL, NULL, 100.6, 0, 0, 1, 'u1', NULL),
            ('s-1', 'user', 'hello hermes', NULL, NULL, NULL, 101, 1, 0, 2, 'm1', NULL),
            ('s-1', 'assistant', 'running', '[{"id":"tc1","function":{"name":"read","arguments":"{\\"path\\":\\"a.txt\\"}"}}]', NULL, 'step', 102, 1, 0, 3, 'm2', NULL),
            ('s-2', 'tool', 'done', NULL, 'tc1', NULL, 201, 1, 0, 4, 'm3', NULL);
        `)
        db.close()

        for (const sid of ['s-1', 's-hidden', 'missing']) {
          expect(await hasHermesSessionViaRust({ dbPath, sessionId: sid })).toBe(
            hasHermesSession({ dbPath, sessionId: sid })
          )
        }

        for (const sid of ['s-1', 'owner-1', 's-hidden', 'missing']) {
          expect(await readHermesChatTranscriptViaRust({ dbPath, sessionId: sid })).toEqual(
            readHermesChatTranscript({ dbPath, sessionId: sid })
          )
        }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  )
})
