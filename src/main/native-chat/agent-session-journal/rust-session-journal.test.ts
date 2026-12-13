import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import { journalContextEpoch } from './context-epochs/journal-context-epoch'
import { readJournalRowsAfter, readJournalSessionEpoch } from './durable-rows/journal-row-table'
import { readDeletedChats } from './journal-deleted-chats'
import { findSequenceGap, resolveJournalResume } from './replay/journal-cursor'
import { RustSessionJournalClient } from './rust-session-journal'

const RUST_BINARY = resolve(
  process.cwd(),
  'native/tavro-rust/target/release',
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

function epochRowJson(epoch: string, seq: number, ts: number): string {
  return JSON.stringify({
    v: 2,
    kind: 'epoch',
    epoch,
    seq,
    fence: 1,
    ts,
    reason: 'session_created',
    providerHandle: { provider: 'codex', threadId: 'thread-1' }
  })
}

function itemRowJson(epoch: string, seq: number, ts: number, itemId: string): string {
  return JSON.stringify({
    v: 2,
    kind: 'item',
    epoch,
    seq,
    fence: 1,
    ts,
    itemId,
    revision: 1,
    body: { kind: 'message', role: 'user', text: `msg-${seq}` }
  })
}

describe('RustSessionJournalClient (4.2c.3 & 4.2c.4 real binary E2E & TS equivalence)', () => {
  const tempDirs: string[] = []
  const clients: RustSessionJournalClient[] = []

  afterEach(async () => {
    for (const c of clients.splice(0)) {
      await c.close()
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('matches TS context-epoch hashing, cursor resume, sequence gap, and SQLite row persistence', async () => {
    expect(existsSync(RUST_BINARY)).toBe(true)
    const dir = mkdtempSync(join(tmpdir(), 'tavro-rust-journal-'))
    tempDirs.push(dir)
    const dbPath = join(dir, 'journal.sqlite')

    const client = new RustSessionJournalClient({
      databasePath: dbPath,
      executable: RUST_BINARY
    })
    clients.push(client)

    expect(await client.info()).toEqual({ readOnly: false })

    // Context epoch SHA-256 equivalence for boundary 1 and boundary > 1.
    expect(await client.contextEpoch('epoch-abc', 1)).toBe(journalContextEpoch('epoch-abc', 1))
    expect(await client.contextEpoch('epoch-abc', 5)).toBe(journalContextEpoch('epoch-abc', 5))
    expect(await client.contextEpoch('epoch-unicode-测试', 42)).toBe(
      journalContextEpoch('epoch-unicode-测试', 42)
    )

    // Resume resolution & sequence gap equivalence.
    const range = { epoch: 'ep-1', lastSequence: 10, oldestSequence: 4 }
    for (const cursor of [
      { epoch: 'other', sequence: 5 },
      { epoch: 'ep-1', sequence: 11 },
      { epoch: 'ep-1', sequence: 2 },
      { epoch: 'ep-1', sequence: 3 },
      { epoch: 'ep-1', sequence: 6 }
    ]) {
      expect(await client.resolveResume(range, cursor)).toEqual(resolveJournalResume(range, cursor))
    }
    expect(await client.findSequenceGap([1, 2, 3], 1)).toEqual(findSequenceGap([1, 2, 3], 1))
    expect(await client.findSequenceGap([1, 2, 5], 1)).toEqual(findSequenceGap([1, 2, 5], 1))

    // Publish epoch & insert rows via Rust, then verify via BOTH Rust and TS SQLite readers!
    await client.publishSessionEpoch('sess-1', 'ws-1', 'ep-1')
    const batch = await client.insertRowsBatch('sess-1', [
      { epoch: 'ep-1', seq: 1, ts: 100, rowJson: epochRowJson('ep-1', 1, 100) },
      { epoch: 'ep-1', seq: 2, ts: 101, rowJson: itemRowJson('ep-1', 2, 101, 'item-1') },
      { epoch: 'ep-1', seq: 3, ts: 102, rowJson: epochRowJson('ep-1', 3, 102) },
      { epoch: 'ep-1', seq: 4, ts: 103, rowJson: itemRowJson('ep-1', 4, 103, 'item-2') }
    ])
    expect(batch.inserted).toBe(4)

    const verify = await client.verifyEpoch('sess-1')
    expect(verify.exists).toBe(true)
    expect(verify.epoch).toBe('ep-1')
    expect(verify.contextBoundary).toBe(3)
    expect(verify.contextEpoch).toBe(journalContextEpoch('ep-1', 3))
    expect(verify.lastSequence).toBe(4)
    expect(verify.damage).toBeNull()
    expect(verify.newer).toBeNull()

    // Read context since seq 2 returns projected rows 3 & 4 with contextEpoch.
    const since = await client.readContextSince('sess-1', {
      epoch: verify.contextEpoch!,
      sequence: 2
    })
    expect(since.ok).toBe(true)
    if (since.ok) {
      expect(since.rows.map((r) => r.seq)).toEqual([3, 4])
      expect(since.rows.every((r) => r.epoch === verify.contextEpoch)).toBe(true)
      expect(since.through).toBe(4)
    }

    // Verify TS SQLite helpers read the exact same epoch and rows from disk.
    const tsDb = new Database(dbPath, { readonly: true })
    try {
      expect(readJournalSessionEpoch(tsDb, 'sess-1')).toBe('ep-1')
      const tsRows = readJournalRowsAfter(tsDb, 'sess-1', 'ep-1', 0)
      const rustRows = await client.readRowsAfter('sess-1', 'ep-1', 0)
      expect(rustRows).toEqual(tsRows)
    } finally {
      tsDb.close()
    }

    // Read-back validation rejects malformed JSON or mismatched seq.
    await expect(
      client.insertRow('sess-1', {
        epoch: 'ep-1',
        seq: 5,
        ts: 104,
        rowJson: itemRowJson('ep-1', 99, 104, 'bad-seq')
      })
    ).rejects.toThrow(/journal_row_rejected/)

    // Atomic epoch replacement deletes old epoch rows when requested.
    const replaced = await client.replaceEpoch(
      'sess-1',
      'ws-1',
      'ep-2',
      [
        { epoch: 'ep-2', seq: 1, ts: 200, rowJson: epochRowJson('ep-2', 1, 200) },
        { epoch: 'ep-2', seq: 2, ts: 201, rowJson: itemRowJson('ep-2', 2, 201, 'item-3') }
      ],
      true
    )
    expect(replaced.previousEpoch).toBe('ep-1')
    expect(replaced.rowsInserted).toBe(2)
    expect(replaced.previousRowsDeleted).toBe(4)
    expect(await client.readSessionEpoch('sess-1')).toBe('ep-2')
  })

  it('prunes expired operations, manages deleted chats and compaction, and enforces schema version guards', async () => {
    expect(existsSync(RUST_BINARY)).toBe(true)
    const dir = mkdtempSync(join(tmpdir(), 'tavro-rust-journal-ret-'))
    tempDirs.push(dir)
    const dbPath = join(dir, 'retention.sqlite')

    const client = new RustSessionJournalClient({
      databasePath: dbPath,
      executable: RUST_BINARY
    })
    clients.push(client)
    expect(await client.info()).toEqual({ readOnly: false })

    // Seed operations directly via TS SQLite to verify Rust retention pruning.
    const db = new Database(dbPath)
    try {
      const expiredKey = 'caller1\u0000op-expired'
      const liveKey = 'caller1\u0000op-live'
      const unknownKey = 'caller1\u0000op-unknown'
      const insert = db.prepare(
        'INSERT INTO agent_session_operations(operation_key, row_json) VALUES (?, ?)'
      )
      insert.run(
        expiredKey,
        JSON.stringify({
          callerKey: 'caller1',
          operationId: 'op-expired',
          fingerprint: 'fp1',
          operationTimestamp: 100,
          recordedAt: 100,
          expiresAt: 500,
          outcome: { status: 'succeeded', sessionId: 's-1' }
        })
      )
      insert.run(
        liveKey,
        JSON.stringify({
          callerKey: 'caller1',
          operationId: 'op-live',
          fingerprint: 'fp2',
          operationTimestamp: 100,
          recordedAt: 100,
          expiresAt: 5000,
          outcome: { status: 'pending' }
        })
      )
      insert.run(
        unknownKey,
        JSON.stringify({
          callerKey: 'caller1',
          operationId: 'op-unknown',
          expiresAt: 300,
          outcome: { status: 'v99_future' }
        })
      )
    } finally {
      db.close()
    }

    const pruned = await client.pruneExpiredOperations(1000)
    expect(pruned).toEqual(['caller1\u0000op-expired'])

    // Deleted chats tombstone roundtrip matches TS `readDeletedChats`.
    await client.writeDeletedChat({
      chatId: 'chat-del-1',
      sessionIds: ['s-1'],
      conversations: [{ provider: 'codex', providerSessionId: 'c-1' }]
    })
    const rustDeleted = await client.readDeletedChats()
    const verifyDb = new Database(dbPath, { readonly: true })
    try {
      expect(rustDeleted).toEqual(readDeletedChats(verifyDb))
    } finally {
      verifyDb.close()
    }

    // Compaction state & incremental page reclaim.
    expect(await client.compactionState()).toEqual({ kind: 'compaction-state', completedAt: null })
    expect(await client.completeCompaction(1_700_000_000_000)).toEqual({
      kind: 'compaction-state',
      completedAt: 1_700_000_000_000
    })
    expect((await client.reclaimPage()).kind).toBe('page-reclaim')

    // Newer user_version (> 4) opens strictly read-only without mutating the DB.
    const futurePath = join(dir, 'future.sqlite')
    const futureDb = new Database(futurePath)
    futureDb.pragma('user_version = 9')
    futureDb.close()

    const roClient = new RustSessionJournalClient({
      databasePath: futurePath,
      executable: RUST_BINARY
    })
    clients.push(roClient)
    expect(await roClient.info()).toEqual({ readOnly: true })
    await expect(roClient.publishSessionEpoch('s-1', 'ws-1', 'ep-1')).rejects.toThrow(
      /journal_read_only/
    )
  })
})
