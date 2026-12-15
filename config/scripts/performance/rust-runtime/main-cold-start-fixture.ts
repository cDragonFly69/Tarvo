import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from '../../../../src/main/sqlite/sync-database.ts'

const SyncDatabaseCtor = (Database as unknown as { default?: typeof Database }).default ?? Database

export const BENCHMARK_SESSION_COUNT = 2_000

function escapeJson(value: string): string {
  return JSON.stringify(value)
}

function persistedRecord(index: number): string {
  const sessionId = `session-${String(index).padStart(8, '0')}`
  const outcomes = [
    'success',
    'failure',
    'cancellation',
    'superseded',
    'interruption',
    'unconfirmed'
  ]
  const outcome = outcomes[index % outcomes.length]
  const lastTurn =
    index % 11 === 0
      ? { state: 'open', at: 1_000 + index * 10 }
      : {
          state: 'settled',
          outcome,
          at: 1_000 + index * 10,
          prompt: `p${index}`.padEnd(200, 'x'),
          reply: `r${index}`.padEnd(200, 'y')
        }
  return `{"schemaVersion":2,"sessionId":${escapeJson(sessionId)},"location":{"executionHostId":"local","wslDistro":null,"workspaceId":"workspace-${index % 25}","workspaceKind":"git-worktree"},"provider":"claude","providerHandleChain":[{"linkId":"link-1","origin":"created","mintedAtFence":7,"observedAt":1000,"handle":{"provider":"claude","sessionId":${escapeJson(`provider-${sessionId}`)},"leafUuid":null}}],"accountHome":{"variable":"CLAUDE_CONFIG_DIR","path":"/home/user/.claude"},"lease":{"sessionId":${escapeJson(sessionId)},"runtimeKind":"native","runtimeFence":7,"handoffStage":null,"provenHandleLinkId":"link-1","ownerProcess":{"hostId":"local","pid":4242,"processStartTimeMs":1700000000000,"spawnToken":"spawn-owner"},"reservedSpawnToken":"spawn-owner","leaseDeadlineAt":60000,"lastRenewedAt":30000,"handoffOperationId":null,"claimKeyId":"key-1","claimStatus":"live","unreconciled":false,"deathEvidence":null},"createdAt":${1000 + index},"updatedAt":${1000 + index * 10},"conversationName":${escapeJson(`Chat ${index}`)},"options":{"model":"saved-model","effort":"high","fastMode":"on"},"lastTurn":${JSON.stringify(lastTurn)}}`
}

/** Creates a realistic synthetic agent-session-domain.db with records, tabs and background metadata. */
export function createBenchmarkDatabase(
  root?: string,
  count = BENCHMARK_SESSION_COUNT
): { root: string; dbPath: string; count: number } {
  const directory = root ?? mkdtempSync(join(tmpdir(), 'tavro-main-cold-start-bench-'))
  const dbPath = join(directory, 'agent-session-domain.db')
  const db = new SyncDatabaseCtor(dbPath)
  try {
    db.exec(`
      CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
      CREATE TABLE agent_session_operations (operation_key TEXT PRIMARY KEY, row_json TEXT NOT NULL);
      CREATE TABLE agent_session_retired_claim_keys (key_id TEXT PRIMARY KEY, retired_at INTEGER NOT NULL);
      CREATE TABLE agent_session_tabs (tab_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, position INTEGER NOT NULL);
      CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO agent_session_store_meta VALUES ('session_tabs_recorded', '1');
    `)
    const insertRecord = db.prepare(
      'INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)'
    )
    const insertTab = db.prepare(
      'INSERT INTO agent_session_tabs (tab_id, session_id, position) VALUES (?, ?, ?)'
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      for (let index = 0; index < count; index += 1) {
        const sessionId = `session-${String(index).padStart(8, '0')}`
        insertRecord.run(sessionId, persistedRecord(index))
        if (index % 2 === 0) {
          insertTab.run(`tab-${index}`, sessionId, index / 2)
        }
      }
      db.prepare('INSERT INTO agent_session_store_meta (key, value) VALUES (?, ?)').run(
        'background_sessions',
        JSON.stringify([`session-${String(1).padStart(8, '0')}`])
      )
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  } finally {
    db.close()
  }
  return { root: directory, dbPath, count }
}
