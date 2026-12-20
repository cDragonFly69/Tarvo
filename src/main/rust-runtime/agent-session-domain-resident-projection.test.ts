import { mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import Database from '../sqlite/sync-database'
import { afterAll, describe, expect, it, vi } from 'vitest'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { encodeAgentSessionRecord } from '../../shared/agent-session/lifecycle/records/agent-session-record-stored-form'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  claudeProviderHandle,
  codexProviderHandle
} from '../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  AgentSessionDomainResidentProjection,
  type AgentSessionDomainResidentProjectionOptions
} from './agent-session-domain-resident-projection'
import { AgentSessionDomainRustUnavailableError } from './rust-agent-session-domain-client'
import { StructuredAgentSessionStatusFeed } from '../native-chat/agent-session-wire/observations/structured-agent-session-status-feed'
import type { AgentSessionStatusEvent } from '../../shared/agent-session/agent-session-wire'
import {
  projectAgentSessionDomainList,
  type AgentSessionDomainListRow
} from '../runtime/agent-session/records/agent-session-domain-list-projection-test-reference'

const MISSING_BINARY = '/nonexistent/tavro-rust-resident-domain-missing'
const roots: string[] = []

afterAll(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

type FixtureOptions = {
  updatedAt?: number
  name?: string
  provider?: 'claude' | 'codex'
  lastTurn?: AgentSessionRecord['lastTurn']
}

function fixtureRecord(sessionId: string, options: FixtureOptions = {}): string {
  const lease = agentSessionLeaseFixture({ sessionId })
  const base = agentSessionRecordFixture(lease)
  const provider = options.provider ?? 'claude'
  return JSON.stringify(
    encodeAgentSessionRecord({
      ...base,
      provider,
      providerHandleChain: [
        {
          ...base.providerHandleChain[0]!,
          handle:
            provider === 'codex'
              ? codexProviderHandle(`thread-${sessionId}`)
              : claudeProviderHandle(`provider-${sessionId}`, null)
        }
      ],
      ...(options.name !== undefined ? { conversationName: options.name } : {}),
      ...(options.lastTurn !== undefined ? { lastTurn: options.lastTurn } : {}),
      updatedAt: options.updatedAt ?? base.updatedAt
    })
  )
}

function createDb(rows: readonly (readonly [string, string])[]): {
  root: string
  dbPath: string
  db: Database.Database
} {
  const root = mkdtempSync(join(tmpdir(), 'tavro-session-resident-'))
  roots.push(root)
  const dbPath = join(root, 'agent-session-domain.db')
  const db = new Database(dbPath)
  db.exec(`
    CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
    CREATE TABLE agent_session_tabs (tab_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, position INTEGER NOT NULL);
    CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO agent_session_store_meta VALUES ('session_tabs_recorded', '1');
    INSERT INTO agent_session_store_meta VALUES ('background_sessions', '[]');
  `)
  const insert = db.prepare(
    'INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)'
  )
  for (const [sessionId, recordJson] of rows) {
    insert.run(sessionId, recordJson)
  }
  return { root, dbPath, db }
}

function standardRows(count: number): [string, string][] {
  return Array.from({ length: count }, (_, index) => {
    const sessionId = `session-${String(index).padStart(8, '0')}`
    const settled = index % 2 === 0
    return [
      sessionId,
      fixtureRecord(sessionId, {
        provider: index % 3 === 0 ? 'claude' : 'codex',
        name: `Chat ${index}`,
        updatedAt: 100 + index * 10,
        lastTurn: settled
          ? { state: 'settled', outcome: 'success', at: 90 + index * 10 }
          : { state: 'open', at: 90 + index * 10 }
      })
    ]
  })
}

function referenceRows(db: Database.Database): Map<string, AgentSessionDomainListRow> {
  const rows = new Map<string, AgentSessionDomainListRow>()
  let cursor: string | undefined
  for (let page = 0; page < 20; page += 1) {
    const result = projectAgentSessionDomainList(db, {
      id: page + 1,
      op: 'list',
      limit: 500,
      ...(cursor !== undefined ? { cursor } : {})
    })
    if (!result.ok) {
      throw new Error(result.error)
    }
    for (const row of result.sessions) {
      rows.set(row.sessionId, row)
    }
    if (!result.hasMore || result.nextCursor === null) {
      return rows
    }
    cursor = result.nextCursor
  }
  throw new Error('reference projection exceeded page cap')
}

function sortedRows(rows: readonly AgentSessionDomainListRow[] | null) {
  return [...(rows ?? [])]
    .map((row) => ({ ...row }))
    .sort((left, right) => left.sessionId.localeCompare(right.sessionId))
}

function sortedReferenceRows(db: Database.Database) {
  return sortedRows([...referenceRows(db).values()])
}

function insertRecord(db: Database.Database, sessionId: string, options: FixtureOptions): void {
  db.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)').run(
    sessionId,
    fixtureRecord(sessionId, options)
  )
}

function updateRecord(db: Database.Database, sessionId: string, options: FixtureOptions): void {
  db.prepare('UPDATE agent_session_records SET record_json = ? WHERE session_id = ?').run(
    fixtureRecord(sessionId, options),
    sessionId
  )
}

function deleteRecord(db: Database.Database, sessionId: string): void {
  db.prepare('DELETE FROM agent_session_records WHERE session_id = ?').run(sessionId)
}

type TestSpawner = {
  spawnProcess: PipedProcessSpawner
  count: () => number
  writes: () => number
  crashOnNextWrite: () => void
  crashAtWrite: (target: number) => void
}

function countingSpawner(): TestSpawner {
  let spawns = 0
  let writes = 0
  let crashAt: number | null = null
  return {
    count: () => spawns,
    writes: () => writes,
    crashOnNextWrite: () => {
      crashAt = writes + 1
    },
    crashAtWrite: (target: number) => {
      crashAt = target
    },
    spawnProcess: (spec) => {
      spawns += 1
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: stdio is piped for the resident session.
      const child = spawnProcess(spec) as ChildProcessWithoutNullStreams
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: harness wraps the piped stdin stream to count NDJSON requests.
      const stdin = child.stdin as unknown as {
        write: (chunk: string | Uint8Array, ...rest: unknown[]) => boolean
      }
      const originalWrite = stdin.write.bind(child.stdin)
      stdin.write = (chunk, ...rest) => {
        writes += 1
        if (crashAt !== null && writes >= crashAt) {
          crashAt = null
          child.kill('SIGKILL')
        }
        return originalWrite(chunk, ...rest)
      }
      return child
    }
  }
}

function projectionOptions(
  dbPath: string,
  spawner: ReturnType<typeof countingSpawner>,
  extra: Partial<AgentSessionDomainResidentProjectionOptions> = {}
): AgentSessionDomainResidentProjectionOptions {
  return {
    databasePath: dbPath,
    spawnProcess: spawner.spawnProcess,
    limit: 5,
    ...extra
  }
}

describe('resident async session-domain projection (real tavro-rust binary)', () => {
  it('recovers multiple agents concurrently with inserts, updates, deletes and status changes', async () => {
    const { dbPath, db } = createDb(standardRows(24))
    const spawner = countingSpawner()
    const projection = new AgentSessionDomainResidentProjection(projectionOptions(dbPath, spawner))
    try {
      const first = await projection.refresh()
      expect(sortedRows(first)).toEqual(sortedReferenceRows(db))
      expect(spawner.count()).toBe(1)
      expect(projection.readStats()).toMatchObject({
        fullSyncs: 1,
        incrementalRefreshes: 0,
        rowCount: 24
      })
      expect(projection.readStats().cursor).toMatch(/^chg:\d+:\d+$/)
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))

      for (let index = 0; index < 8; index += 1) {
        const sessionId = `session-new-${String(index).padStart(4, '0')}`
        insertRecord(db, sessionId, {
          provider: index % 2 === 0 ? 'claude' : 'codex',
          name: `New ${index}`,
          updatedAt: 4000 + index * 10,
          lastTurn: { state: 'open', at: 3900 + index * 10 }
        })
      }
      updateRecord(db, 'session-00000003', {
        provider: 'codex',
        name: 'Renamed',
        updatedAt: 4500,
        lastTurn: { state: 'settled', outcome: 'success', at: 4490 }
      })
      updateRecord(db, 'session-00000004', {
        provider: 'codex',
        name: 'Chat 4',
        updatedAt: 4600,
        lastTurn: { state: 'settled', outcome: 'failure', at: 4590 }
      })
      deleteRecord(db, 'session-00000005')
      deleteRecord(db, 'session-00000006')

      const concurrent = await Promise.all([
        projection.refresh(),
        projection.refresh(),
        projection.refresh(),
        projection.refresh()
      ])
      for (const rows of concurrent) {
        expect(sortedRows(rows)).toEqual(sortedReferenceRows(db))
      }
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))
      expect(spawner.count()).toBe(1)
      expect(projection.readStats().fullSyncs).toBe(1)
      expect(projection.readStats().incrementalRefreshes).toBe(2)
      const byId = new Map((projection.rows() ?? []).map((row) => [row.sessionId, row]))
      expect(byId.get('session-00000003')).toMatchObject({
        conversationName: 'Renamed',
        status: 'done',
        unread: true
      })
      expect(byId.has('session-00000005')).toBe(false)
      expect(byId.has('session-00000006')).toBe(false)

      insertRecord(db, 'session-after-reconnect-1', {
        provider: 'claude',
        name: 'After',
        updatedAt: 9999,
        lastTurn: { state: 'settled', outcome: 'success', at: 9990 }
      })
      await projection.refresh()
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))
      expect(spawner.count()).toBe(1)
      expect(projection.readStats().fullSyncs).toBe(1)
    } finally {
      await projection.dispose()
      db.close()
    }
  })

  it('resyncs on invalid cursor, cursor rollback, database rebuild and missing binary', async () => {
    const { dbPath, db } = createDb(standardRows(8))
    const spawner = countingSpawner()
    const projection = new AgentSessionDomainResidentProjection(
      projectionOptions(dbPath, spawner, { limit: 3 })
    )
    try {
      await projection.refresh()
      expect(projection.readStats().fullSyncs).toBe(1)

      // A corrupted cursor fails in Rust and falls back to one full resident sync.
      insertRecord(db, 'session-invalid-cursor-1', { updatedAt: 5000, name: 'Cursor' })
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: regression test corrupts the private resident cursor.
      const internals = projection as unknown as { cursor?: string }
      internals.cursor = 'bogus-cursor'
      await projection.refresh()
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))
      expect(projection.readStats()).toMatchObject({ fullSyncs: 2, incrementalRefreshes: 1 })
      expect(spawner.count()).toBe(1)

      // Moving an existing record below the saved cursor triggers the server resync flag.
      updateRecord(db, 'session-00000002', {
        provider: 'codex',
        name: 'Rolled Back',
        updatedAt: 10,
        lastTurn: { state: 'settled', outcome: 'success', at: 5 }
      })
      await projection.refresh()
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))
      expect(projection.readStats().fullSyncs).toBe(3)
      expect(spawner.count()).toBe(1)

      // Replacing the database file makes the resident process reopen and reload from scratch.
      const replacement = join(roots.at(-1)!, 'replacement.db')
      db.close()
      const nextDb = new Database(replacement)
      nextDb.exec(`
        CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
        CREATE TABLE agent_session_tabs (tab_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, position INTEGER NOT NULL);
        CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO agent_session_store_meta VALUES ('session_tabs_recorded', '1');
        INSERT INTO agent_session_store_meta VALUES ('background_sessions', '[]');
      `)
      insertRecord(nextDb, 'session-rebuilt-1', {
        provider: 'claude',
        name: 'Rebuilt',
        updatedAt: 700,
        lastTurn: { state: 'open', at: 690 }
      })
      insertRecord(nextDb, 'session-rebuilt-2', {
        provider: 'codex',
        name: 'Rebuilt Codex',
        updatedAt: 800,
        lastTurn: { state: 'settled', outcome: 'success', at: 790 }
      })
      nextDb.close()
      renameSync(replacement, dbPath)
      const rebuiltDb = new Database(dbPath)
      try {
        await projection.refresh()
        expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(rebuiltDb))
        expect(spawner.count()).toBe(2)
        expect(projection.readStats().fullSyncs).toBe(4)

        insertRecord(rebuiltDb, 'session-rebuilt-3', {
          provider: 'claude',
          name: 'Incremental after rebuild',
          updatedAt: 900
        })
        await projection.refresh()
        expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(rebuiltDb))
        expect(spawner.count()).toBe(2)
        expect(projection.readStats().fullSyncs).toBe(4)
      } finally {
        rebuiltDb.close()
      }
    } finally {
      await projection.dispose()
      try {
        db.close()
      } catch {}
    }

    const missing = new AgentSessionDomainResidentProjection({
      databasePath: dbPath,
      executable: MISSING_BINARY
    })
    try {
      await expect(missing.refresh()).rejects.toThrow(AgentSessionDomainRustUnavailableError)
    } finally {
      await missing.dispose()
    }
  })

  it('coalesces concurrent refreshes into one in-flight and one trailing run', async () => {
    const { dbPath, db } = createDb(standardRows(4))
    const spawner = countingSpawner()
    const projection = new AgentSessionDomainResidentProjection(projectionOptions(dbPath, spawner))
    try {
      await projection.refresh()
      updateRecord(db, 'session-00000000', {
        provider: 'claude',
        name: 'Coalesced',
        updatedAt: 8_000,
        lastTurn: { state: 'settled', outcome: 'success', at: 7_990 }
      })
      const batches = await Promise.all(Array.from({ length: 8 }, () => projection.refresh()))
      for (const rows of batches) {
        expect(sortedRows(rows)).toEqual(sortedReferenceRows(db))
      }
      expect(projection.readStats()).toMatchObject({
        fullSyncs: 1,
        incrementalRefreshes: 2,
        changeRequests: 3,
        rowCount: 4
      })
      expect(spawner.count()).toBe(1)
      updateRecord(db, 'session-00000001', {
        provider: 'codex',
        name: 'Next',
        updatedAt: 8_100
      })
      await projection.refresh()
      expect(projection.readStats().incrementalRefreshes).toBe(3)
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))
    } finally {
      await projection.dispose()
      db.close()
    }
  })

  it('keeps the previous complete state when a later incremental page fails', async () => {
    const { dbPath, db } = createDb(standardRows(8))
    const spawner = countingSpawner()
    const projection = new AgentSessionDomainResidentProjection(
      projectionOptions(dbPath, spawner, { limit: 2 })
    )
    try {
      await projection.refresh()
      const beforeRows = sortedRows(projection.rows())
      const beforeStats = projection.readStats()
      for (let index = 0; index < 6; index += 1) {
        const sessionId = `session-0000000${index}`
        updateRecord(db, sessionId, {
          provider: index % 2 === 0 ? 'claude' : 'codex',
          name: `Changed ${index}`,
          updatedAt: 5_000 + index * 10,
          lastTurn: { state: 'open', at: 4_990 + index * 10 }
        })
      }
      spawner.crashAtWrite(spawner.writes() + 2)
      await expect(projection.refresh()).rejects.toThrow()
      expect(sortedRows(projection.rows())).toEqual(beforeRows)
      expect(projection.readStats()).toMatchObject({
        rowCount: beforeStats.rowCount,
        cursor: beforeStats.cursor
      })
      expect(projection.readStats().transientFailure).not.toBeNull()

      await projection.refresh()
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))
      expect(spawner.count()).toBe(2)
      expect(projection.readStats().transientFailure).toBeNull()
    } finally {
      await projection.dispose()
      db.close()
    }
  })

  it('recovers a runtime failure through subscribe-triggered resident rebuild', async () => {
    const { dbPath, db } = createDb(standardRows(6))
    const spawner = countingSpawner()
    const projection = new AgentSessionDomainResidentProjection(projectionOptions(dbPath, spawner))
    try {
      await projection.refresh()
      const beforeRows = sortedRows(projection.rows())
      expect(projection.readStats().transientFailure).toBeNull()

      spawner.crashOnNextWrite()
      await expect(projection.refresh()).rejects.toThrow()
      expect(projection.readStats().transientFailure).not.toBeNull()
      expect(sortedRows(projection.rows())).toEqual(beforeRows)

      updateRecord(db, 'session-00000000', {
        provider: 'claude',
        name: 'Recovered Name',
        updatedAt: 7_777,
        lastTurn: { state: 'settled', outcome: 'success', at: 7_770 }
      })
      const events: AgentSessionStatusEvent[] = []
      const feed = new StructuredAgentSessionStatusFeed({
        sessions: new Map(),
        getConversation: () => null,
        listConversations: () => [],
        listConversationProjection: () => projection.rows(),
        refreshConversationProjection: () => projection.refresh(),
        now: () => 1,
        logger: { warn: () => {}, error: () => {} }
      })
      const unsubscribe = feed.subscribe({ id: 'status', emit: (event) => events.push(event) })
      await vi.waitFor(() => {
        expect(projection.readStats().transientFailure).toBeNull()
      })
      expect(spawner.count()).toBe(2)
      expect(sortedRows(projection.rows())).toEqual(sortedReferenceRows(db))
      await vi.waitFor(() => {
        const recovered = events.some(
          (event) =>
            event.type === 'snapshot' &&
            event.conversationNames?.some(
              (note) =>
                note.sessionId === 'session-00000000' && note.conversationName === 'Recovered Name'
            ) === true
        )
        expect(recovered).toBe(true)
      })
      unsubscribe()
    } finally {
      await projection.dispose()
      db.close()
    }
  })
})
