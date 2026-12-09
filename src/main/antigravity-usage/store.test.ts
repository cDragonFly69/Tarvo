import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import Database from '../sqlite/sync-database'
import { AntigravityUsageStore } from './store'
import { AntigravityJournalUsageScan } from './journal-usage-scan'
import { build } from 'esbuild'
import { resolve } from 'node:path'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { UsageScanWorkerClient } from '../usage/scan-worker/usage-scan-worker-client'

const COMPLETED_AT = Date.parse('2026-12-07T12:00:00.000Z')
const UNTIL_TIME = '2026-12-08T00:00:00.000Z'

function createJournalTables(db: Database.Database) {
  db.exec(`CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT);
    CREATE TABLE journal_chat_state(session_id TEXT, epoch TEXT, last_sequence INTEGER);
    CREATE TABLE journal_items(session_id TEXT, item_id TEXT, revision INTEGER, kind TEXT, root INTEGER, payload_json TEXT);`)
}

it('projects latest durable turn revisions once and keeps missing accounting null across rescans', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-antigravity-usage-'))
  const db = new Database(join(directory, 'agent-session-domain.db'))
  createJournalTables(db)
  db.prepare('INSERT INTO journal_chat_state VALUES(?,?,?)').run('session', 'epoch', 3)
  db.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run(
    'session',
    JSON.stringify({ provider: 'antigravity' })
  )
  const add = db.prepare('INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)')
  const body = { kind: 'turn', state: 'completed', completedAt: COMPLETED_AT }
  const tokens = {
    inputTokens: 100,
    cacheReadInputTokens: 20,
    cacheCreationInputTokens: 10,
    outputTokens: 5
  }
  add.run(
    'session',
    'known',
    1,
    'turn',
    1,
    JSON.stringify({
      body: { ...body, tokenUsage: { scope: 'turn', tokens: { ...tokens, inputTokens: 50 } } }
    })
  )
  add.run(
    'session',
    'known',
    2,
    'turn',
    1,
    JSON.stringify({ body: { ...body, tokenUsage: { scope: 'turn', tokens } } })
  )
  add.run(
    'session',
    'missing',
    1,
    'turn',
    1,
    JSON.stringify({ body: { ...body, contextUsage: { used: { tokens: 999999 } } } })
  )
  db.close()
  const entry = join(directory, 'usage-scan-worker.cjs')
  await build({
    entryPoints: [resolve('src/main/usage/scan-worker/usage-scan-worker-entry.ts')],
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  })
  const client = new UsageScanWorkerClient({
    workerFactory: () =>
      spawnWorkerThread(entry, {
        name: 'tavro-usage-scan',
        env: { ...process.env, TAVRO_RUST_RUNTIME_PATH: resolveRustRuntimePath() }
      })
  })
  const store = new AntigravityUsageStore(
    {
      userDataPath: directory,
      signal: new AbortController().signal,
      readCatalog: async () => ({ repoIds: [], worktreesByRepo: [] }),
      claudeProfileDirs: async () => [],
      telemetry: { isEnabled: async () => false, capture: async () => false }
    },
    (path) => client.antigravity(path, [])
  )
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(UNTIL_TIME))
  try {
    await store.setEnabled(true)
    const snapshot = await store.getSnapshot('tavro', '24h', 10, UNTIL_TIME)
    expect(snapshot.summary).toMatchObject({
      events: 2,
      sessions: 1,
      totalTokens: 135,
      inputTokens: 130,
      cachedInputTokens: 30,
      cacheWriteInputTokens: 10,
      measuredUsageEvents: 1,
      missingUsageEvents: 1,
      estimatedCostUsd: null
    })
    expect(snapshot.daily).toHaveLength(1)
    expect(snapshot.daily[0]).toMatchObject({
      inputTokens: 130,
      cachedInputTokens: 30,
      cacheWriteInputTokens: 10,
      outputTokens: 5,
      totalTokens: 135
    })
    expect(snapshot.modelBreakdown).toHaveLength(1)
    expect(snapshot.modelBreakdown[0]).toMatchObject({
      inputTokens: 130,
      cachedInputTokens: 30,
      cacheWriteInputTokens: 10,
      outputTokens: 5,
      totalTokens: 135
    })
    await store.refresh(true)
    expect((await store.getSnapshot('tavro', '24h', 10, UNTIL_TIME)).summary.totalTokens).toBe(135)
    const log = await store.getUsageLog('tavro')
    expect(log).toHaveLength(2)
    expect(log.find((event) => event.id.endsWith(':missing'))?.totalTokens).toBeNull()
  } finally {
    clock.mockRestore()
    await store.flush()
    await client.dispose()
    await rm(directory, { recursive: true, force: true })
  }
})

it('reuses unchanged session projections, reloads revised epochs and removes deleted sessions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-antigravity-journal-'))
  const dbPath = join(directory, 'agent-session-domain.db')
  const db = new Database(dbPath)
  createJournalTables(db)
  const payload = (inputTokens: number) =>
    JSON.stringify({
      body: {
        kind: 'turn',
        state: 'completed',
        completedAt: COMPLETED_AT,
        tokenUsage: {
          scope: 'turn',
          tokens: {
            inputTokens,
            cacheReadInputTokens: 1,
            cacheCreationInputTokens: 2,
            outputTokens: 3
          }
        }
      }
    })
  try {
    for (const [id, input] of [
      ['first', 10],
      ['second', 20]
    ] as const) {
      db.prepare('INSERT INTO agent_session_records VALUES (?,?)').run(
        id,
        JSON.stringify({ provider: 'antigravity' })
      )
      db.prepare('INSERT INTO journal_chat_state VALUES (?,?,?)').run(id, 'epoch', 1)
      db.prepare('INSERT INTO journal_items VALUES (?,?,?,?,?,?)').run(
        id,
        'turn',
        1,
        'turn',
        1,
        payload(input)
      )
    }
    const scanner = new AntigravityJournalUsageScan()
    const first = await scanner.scan(dbPath)
    expect(first).toMatchObject({ scannedSessions: 2, reusedSessions: 0 })
    const unchanged = await scanner.scan(dbPath)
    expect(unchanged).toMatchObject({ scannedSessions: 0, reusedSessions: 2 })
    expect(unchanged.events[0]).toBe(first.events[0])
    db.prepare('UPDATE journal_items SET revision=?,payload_json=? WHERE session_id=?').run(
      2,
      payload(30),
      'first'
    )
    db.prepare('UPDATE journal_chat_state SET last_sequence=? WHERE session_id=?').run(2, 'first')
    const changed = await scanner.scan(dbPath)
    expect(changed).toMatchObject({ scannedSessions: 1, reusedSessions: 1 })
    expect(changed.events.map((event) => event.totalTokens)).toEqual([36, 26])
    db.prepare('DELETE FROM agent_session_records WHERE session_id=?').run('second')
    const removed = await scanner.scan(dbPath)
    expect(removed).toMatchObject({ scannedSessions: 0, reusedSessions: 1 })
    expect(removed.events.map((event) => event.sessionId)).toEqual(['first'])
    db.prepare('UPDATE journal_items SET revision=?,payload_json=? WHERE session_id=?').run(
      1,
      payload(50),
      'first'
    )
    db.prepare('UPDATE journal_chat_state SET epoch=?,last_sequence=? WHERE session_id=?').run(
      'replacement',
      1,
      'first'
    )
    expect((await scanner.scan(dbPath)).events[0].totalTokens).toBe(56)
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})
