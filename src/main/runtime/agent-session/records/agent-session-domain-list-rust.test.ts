import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import Database from '../../../sqlite/sync-database'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { encodeAgentSessionRecord } from '../../../../shared/agent-session/lifecycle/records/agent-session-record-stored-form'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { loadAgentSessionStoreRows } from './agent-session-record-rows'
import { listAgentSessionConversations } from './agent-session-store-state'
import {
  structuredAgentSessionNamingSnapshot,
  type StructuredAgentSessionStatusFeedDeps
} from '../../../native-chat/agent-session-wire/observations/structured-agent-session-status-feed-deps'
import {
  AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES,
  projectAgentSessionDomainList,
  type AgentSessionDomainListRequest,
  type AgentSessionDomainListRow
} from './agent-session-domain-list-projection-test-reference'
import {
  AgentSessionDomainRustSession,
  AgentSessionDomainRustUnavailableError
} from '../../../rust-runtime/rust-agent-session-domain-client'
import {
  AgentSessionDomainCursorReader,
  invokeAgentSessionDomainList,
  queryAllAgentSessionDomainList
} from '../../../rust-runtime/agent-session-domain-test-reference'

const MISSING_BINARY = '/nonexistent/tavro-rust-session-domain-missing'
const roots: string[] = []

afterAll(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function tempDb(): string {
  const root = mkdtempSync(join(tmpdir(), 'tavro-session-domain-list-'))
  roots.push(root)
  return join(root, 'agent-session-domain.db')
}

type RecordOptions = {
  updatedAt?: number
  createdAt?: number
  name?: string
  lastTurn?: AgentSessionRecord['lastTurn']
  sleptAt?: number
  forkedFrom?: AgentSessionRecord['forkedFrom']
  neverStarted?: boolean
}

function persistedRecord(sessionId: string, options: RecordOptions = {}) {
  const lease = options.neverStarted
    ? agentSessionLeaseFixture({
        sessionId,
        runtimeFence: 1,
        claimStatus: 'released',
        ownerProcess: null,
        reservedSpawnToken: null,
        handoffStage: null,
        provenHandleLinkId: null,
        deathEvidence: null
      })
    : agentSessionLeaseFixture({ sessionId })
  const fixture = agentSessionRecordFixture(lease)
  const record: AgentSessionRecord = {
    ...fixture,
    providerHandleChain: options.neverStarted ? [] : fixture.providerHandleChain,
    ...(options.name !== undefined ? { conversationName: options.name } : {}),
    ...(options.lastTurn !== undefined ? { lastTurn: options.lastTurn } : {}),
    ...(options.sleptAt !== undefined ? { sleptAt: options.sleptAt } : {}),
    ...(options.forkedFrom !== undefined ? { forkedFrom: options.forkedFrom } : {}),
    createdAt: options.createdAt ?? fixture.createdAt,
    updatedAt: options.updatedAt ?? fixture.updatedAt
  }
  return encodeAgentSessionRecord(record)
}

function createFixtureDatabase(): { dbPath: string; db: Database.Database } {
  const dbPath = tempDb()
  const db = new Database(dbPath)
  db.exec(`
    CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
    CREATE TABLE agent_session_operations (operation_key TEXT PRIMARY KEY, row_json TEXT NOT NULL);
    CREATE TABLE agent_session_retired_claim_keys (key_id TEXT PRIMARY KEY, retired_at INTEGER NOT NULL);
    CREATE TABLE agent_session_tabs (tab_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, position INTEGER NOT NULL);
    CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO agent_session_store_meta VALUES ('session_tabs_recorded', '1');
    INSERT INTO agent_session_store_meta VALUES ('background_sessions', '["session-bbbbbbbb","unterminated"]');
  `)
  const insert = db.prepare(
    'INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)'
  )
  const rows: [string, string][] = [
    [
      'session-aaaaaaaa',
      JSON.stringify(
        persistedRecord('session-aaaaaaaa', {
          name: 'Alpha',
          createdAt: 10,
          updatedAt: 100,
          lastTurn: { state: 'settled', outcome: 'success', at: 90, prompt: 'hi', reply: 'ok' }
        })
      )
    ],
    [
      'session-bbbbbbbb',
      JSON.stringify(
        persistedRecord('session-bbbbbbbb', {
          name: 'Beta',
          updatedAt: 200,
          lastTurn: { state: 'settled', outcome: 'failure', at: 180 }
        })
      )
    ],
    [
      'session-cccccccc',
      JSON.stringify(
        persistedRecord('session-cccccccc', {
          name: 'Gamma',
          updatedAt: 300,
          lastTurn: { state: 'open', at: 290 }
        })
      )
    ],
    [
      'session-dddddddd',
      JSON.stringify(persistedRecord('session-dddddddd', { updatedAt: 400, neverStarted: true }))
    ],
    [
      'session-eeeeeeee',
      JSON.stringify(
        persistedRecord('session-eeeeeeee', {
          updatedAt: 500,
          lastTurn: { state: 'settled', outcome: 'cancellation', at: 490 }
        })
      )
    ],
    [
      'session-ffffffff',
      JSON.stringify(
        persistedRecord('session-ffffffff', {
          updatedAt: 600,
          lastTurn: { state: 'settled', outcome: 'superseded', at: 590 }
        })
      )
    ],
    [
      'session-gggggggg',
      JSON.stringify(
        persistedRecord('session-gggggggg', {
          updatedAt: 700,
          lastTurn: { state: 'settled', outcome: 'unconfirmed', at: 690 }
        })
      )
    ],
    [
      'session-hhhhhhhh',
      JSON.stringify(
        persistedRecord('session-hhhhhhhh', {
          name: 'Fork',
          updatedAt: 800,
          forkedFrom: {
            sessionId: 'session-aaaaaaaa',
            itemId: 'item-1',
            childBoundary: { kind: 'start' },
            plainName: true
          },
          lastTurn: { state: 'settled', outcome: 'success', at: 790 }
        })
      )
    ],
    [
      'session-iiiiiiii',
      JSON.stringify(
        persistedRecord('session-iiiiiiii', {
          name: 'Slept',
          updatedAt: 900,
          sleptAt: 123,
          lastTurn: { state: 'open', at: 850 }
        })
      )
    ],
    [
      'session-jjjjjjjj',
      JSON.stringify(
        persistedRecord('session-jjjjjjjj', {
          name: '聊天🚀',
          updatedAt: 1000,
          lastTurn: { state: 'settled', outcome: 'success', at: 990 }
        })
      )
    ],
    ['session-bad-json-1', '{not json'],
    [
      'session-mismatch-1',
      JSON.stringify(persistedRecord('session-original-1', { updatedAt: 1100 }))
    ],
    [
      'session-invalid-1',
      JSON.stringify({
        ...persistedRecord('session-invalid-1', { updatedAt: 1200 }),
        location: null
      })
    ],
    [
      'session-oversize-1',
      JSON.stringify({ blob: 'a'.repeat(AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES) })
    ]
  ]
  for (const [id, json] of rows) {
    insert.run(id, json)
  }
  const tab = db.prepare(
    'INSERT INTO agent_session_tabs (tab_id, session_id, position) VALUES (?, ?, ?)'
  )
  tab.run('tab-a', 'session-aaaaaaaa', 0)
  tab.run('tab-b', 'session-bbbbbbbb', 1)
  tab.run('tab-c', 'session-cccccccc', 2)
  db.close()
  return { dbPath, db: new Database(dbPath) }
}

describe('agent-session-domain.db session list projection (real tavro-rust binary)', () => {
  it('matches the TS reference for list pagination, sorting, unread/status aggregates and boundaries', () => {
    const { dbPath, db } = createFixtureDatabase()
    try {
      const requests = [
        { id: 1, op: 'list' as const, limit: 4 },
        { id: 2, op: 'list' as const, limit: 4 },
        { id: 3, op: 'list' as const, limit: 0 },
        { id: 4, op: 'list' as const, limit: 99_999 },
        { id: 5, op: 'changes' as const, limit: 3 },
        { id: 6, op: 'changes' as const, limit: 5 }
      ]
      let listCursor: string | undefined
      const listRows: AgentSessionDomainListRow[] = []
      for (let page = 1; page <= 4; page += 1) {
        const request = { id: page, op: 'list' as const, limit: 4, cursor: listCursor }
        const ts = projectAgentSessionDomainList(db, request)
        const rust = invokeAgentSessionDomainList(dbPath, request)
        expect(rust).toEqual(ts)
        if (!rust.ok) {
          throw new Error('unexpected projection error')
        }
        listRows.push(...rust.sessions)
        if (!rust.hasMore) {
          expect(rust.nextCursor).toBeNull()
          break
        }
        expect(rust.nextCursor).not.toBeNull()
        listCursor = rust.nextCursor ?? undefined
      }
      expect(listRows).toHaveLength(14)
      // All statuses, unread semantics, boundaries and ordering match.
      expect(listRows.map((row) => row.status)).toEqual([
        'done',
        'failed',
        'working',
        'idle',
        'interrupted',
        'idle',
        'unconfirmed',
        'done',
        'working',
        'done',
        'unreadable',
        'unreadable',
        'unreadable',
        'unreadable'
      ])
      expect(listRows.filter((row) => row.unread).map((row) => row.sessionId)).toEqual([
        'session-aaaaaaaa',
        'session-bbbbbbbb',
        'session-hhhhhhhh',
        'session-jjjjjjjj'
      ])
      expect(listRows[0]).toMatchObject({
        sessionId: 'session-aaaaaaaa',
        readable: true,
        conversationName: 'Alpha',
        tabId: 'tab-a',
        tabPosition: 0,
        neverStarted: false,
        lastTurn: { state: 'settled', outcome: 'success', at: 90, prompt: 'hi', reply: 'ok' }
      })
      expect(listRows[1]).toMatchObject({ background: true, tabId: 'tab-b', tabPosition: 1 })
      expect(listRows[3]).toMatchObject({ neverStarted: true, status: 'idle', unread: false })
      expect(listRows[7]).toMatchObject({
        forkedFromSessionId: 'session-aaaaaaaa',
        forkedFromPlainName: true
      })
      expect(listRows[8]).toMatchObject({ sleptAt: 123 })
      expect(listRows[9]).toMatchObject({ conversationName: '聊天🚀' })
      expect(listRows[10]).toMatchObject({ unreadableReason: 'unsupported_schema' })
      expect(listRows[11]).toMatchObject({ unreadableReason: 'record_key_session_id_mismatch' })
      expect(listRows[12]).toMatchObject({ unreadableReason: 'current_shape_invalid' })
      expect(listRows[13]).toMatchObject({ unreadableReason: 'record_too_large' })
      for (const request of requests) {
        const ts = projectAgentSessionDomainList(db, request)
        if (request.op === 'list') {
          continue
        }
        const rust = invokeAgentSessionDomainList(dbPath, request)
        expect(rust).toEqual(ts)
      }
      const page1 = invokeAgentSessionDomainList(dbPath, { id: 1, op: 'list', limit: 4 })
      expect(page1.aggregate).toEqual({
        total: 4,
        readable: 4,
        unreadable: 0,
        unread: 2,
        statusCounts: {
          idle: 1,
          working: 1,
          done: 1,
          failed: 1,
          interrupted: 0,
          unconfirmed: 0,
          unreadable: 0
        }
      })
      const clampedLow = invokeAgentSessionDomainList(dbPath, { id: 2, op: 'list', limit: 0 })
      expect(clampedLow.limit).toBe(1)
      const clampedHigh = invokeAgentSessionDomainList(dbPath, {
        id: 3,
        op: 'list',
        limit: 99_999
      })
      expect(clampedHigh.limit).toBe(500)
    } finally {
      db.close()
    }
  })

  it('matches the TS reference for incremental changes cursors and explicit failures', () => {
    const { dbPath, db } = createFixtureDatabase()
    try {
      let cursor: string | undefined
      const changes: AgentSessionDomainListRow[] = []
      for (let page = 0; page < 10; page += 1) {
        const request = { id: page + 1, op: 'changes' as const, limit: 3, cursor }
        const ts = projectAgentSessionDomainList(db, request)
        const rust = invokeAgentSessionDomainList(dbPath, request)
        expect(rust).toEqual(ts)
        if (!rust.ok) {
          throw new Error('unexpected changes error')
        }
        changes.push(...rust.sessions)
        if (!rust.hasMore) {
          break
        }
        cursor = rust.nextCursor ?? undefined
      }
      expect(changes).toHaveLength(14)
      expect(changes[0]?.sessionId).toBe('session-bad-json-1')
      expect(changes.map((row) => row.sessionId)).toContain('session-aaaaaaaa')
      expect(changes.at(-1)?.sessionId).toBe('session-invalid-1')
      for (const request of [
        { id: 1, op: 'list' as const, cursor: 'bogus' },
        { id: 2, op: 'changes' as const, cursor: 'chg:bad' },
        { id: 3, op: 'nope' as const }
      ]) {
        const typedRequest = request as unknown as AgentSessionDomainListRequest
        const ts = projectAgentSessionDomainList(db, typedRequest)
        expect(ts.ok).toBe(false)
        expect(() => invokeAgentSessionDomainList(dbPath, typedRequest)).toThrow(
          AgentSessionDomainRustUnavailableError
        )
      }
    } finally {
      db.close()
    }
  })

  it('keeps readable listing order and fields equivalent to the existing TS store projection', () => {
    const { dbPath, db } = createFixtureDatabase()
    try {
      const state = loadAgentSessionStoreRows(db)
      const conversations = listAgentSessionConversations(state)
      const rows = queryAllAgentSessionDomainList({ databasePath: dbPath })
      const readableRows = rows.filter((row) => row.readable)
      expect(readableRows.map((row) => row.sessionId)).toEqual(
        conversations.map((conversation) => conversation.sessionId)
      )
      for (const [index, row] of readableRows.entries()) {
        const conversation = conversations[index]!
        expect(row).toMatchObject({
          sessionId: conversation.sessionId,
          provider: conversation.provider,
          location: conversation.location,
          ...(conversation.conversationName !== undefined
            ? { conversationName: conversation.conversationName }
            : {}),
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
          neverStarted: conversation.neverStarted,
          ...(conversation.lastTurn ? { lastTurn: conversation.lastTurn } : {})
        })
      }
    } finally {
      db.close()
    }
  })

  it('feeds the status-feed naming snapshot identically to the in-memory conversation list', () => {
    const { dbPath, db } = createFixtureDatabase()
    try {
      const state = loadAgentSessionStoreRows(db)
      const conversations = listAgentSessionConversations(state)
      const projected = queryAllAgentSessionDomainList({ databasePath: dbPath })
      const base = {
        sessions: new Map(),
        getConversation: () => null,
        now: () => 1,
        logger: { warn: () => {}, error: () => {} }
      }
      const fromStore = structuredAgentSessionNamingSnapshot({
        ...base,
        listConversations: () => conversations
      } as unknown as StructuredAgentSessionStatusFeedDeps)
      const fromProjection = structuredAgentSessionNamingSnapshot({
        ...base,
        listConversationProjection: () => projected
      } as unknown as StructuredAgentSessionStatusFeedDeps)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub declares only the fields the naming snapshot reads.
      expect(fromProjection).toEqual(fromStore)
    } finally {
      db.close()
    }
  })

  it('matches TS for corrupted optional record fields and providerContextBoundary afterFence', () => {
    const dbPath = tempDb()
    const db = new Database(dbPath)
    try {
      db.exec(`
        CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
        CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      `)
      const insert = db.prepare(
        'INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)'
      )
      const withFields = (
        record: ReturnType<typeof persistedRecord>,
        fields: Record<string, unknown>
      ) => ({
        ...record,
        ...fields
      })
      const validCcSwitch = {
        route: {
          app: 'claude',
          providerId: `ccs-${'a'.repeat(64)}`,
          model: 'claude-sonnet',
          effort: 'high'
        },
        endpointIdentity: 'b'.repeat(64),
        source: 'official'
      }
      const valid = withFields(persistedRecord('session-valid-opt-1', { updatedAt: 10 }), {
        ccSwitch: validCcSwitch,
        usageLimitContinueCancel: { turnItemId: 'turn-1', resetsAt: 123, cancelled: false },
        rewind: {
          operationId: 'op-1',
          callerKey: 'caller-1',
          itemId: 'item-1',
          expectedEpoch: 'epoch-1',
          phase: 'prepared'
        },
        providerContextBoundary: { operationId: 'clear-1', afterFence: 7, clearedAt: 100 },
        conversationCommand: {
          command: 'clear',
          state: 'completed',
          operationId: 'op-2',
          callerKey: 'caller-2',
          phase: 'prepared',
          runtimeFence: 7
        }
      })
      insert.run('session-valid-opt-1', JSON.stringify(valid))
      const corrupted: Record<string, unknown>[] = [
        {
          ccSwitch: {
            route: { app: 'claude', providerId: 'bad-provider', model: 'm' },
            endpointIdentity: 'a'.repeat(64)
          }
        },
        { ccSwitch: validCcSwitch, ccSwitchReset: true },
        { usageLimitContinueCancel: { turnItemId: '', resetsAt: 1 } },
        {
          rewind: {
            operationId: 'op',
            callerKey: 'caller',
            itemId: 'item',
            expectedEpoch: 'epoch',
            phase: 'bogus'
          }
        },
        { providerContextBoundary: { operationId: 'op', afterFence: 8, clearedAt: 1 } },
        {
          conversationCommand: {
            command: 'clear',
            state: 'completed',
            operationId: 'op',
            callerKey: 'caller',
            phase: 'bogus'
          }
        }
      ]
      for (const [index, fields] of corrupted.entries()) {
        const sessionId = `session-bad-opt-${index + 1}`
        insert.run(sessionId, JSON.stringify(withFields(persistedRecord(sessionId), fields)))
      }
      const request = { id: 1, op: 'list' as const, limit: 100 }
      const ts = projectAgentSessionDomainList(db, request)
      const rust = invokeAgentSessionDomainList(dbPath, request)
      expect(rust).toEqual(ts)
      if (!rust.ok) {
        throw new Error('unexpected projection error')
      }
      const byId = new Map(rust.sessions.map((row) => [row.sessionId, row]))
      expect(byId.get('session-valid-opt-1')).toMatchObject({ readable: true })
      for (const [index] of corrupted.entries()) {
        expect(byId.get(`session-bad-opt-${index + 1}`)).toMatchObject({
          readable: false,
          unreadableReason: 'current_shape_invalid'
        })
      }
    } finally {
      db.close()
    }
  })

  it('keeps background_sessions when agent_session_tabs is missing', () => {
    const dbPath = tempDb()
    const db = new Database(dbPath)
    try {
      db.exec(`
        CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
        CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO agent_session_store_meta VALUES ('session_tabs_recorded', '1');
        INSERT INTO agent_session_store_meta VALUES ('background_sessions', '["session-bbbbbbbb"]');
      `)
      db.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run(
        'session-bbbbbbbb',
        JSON.stringify(persistedRecord('session-bbbbbbbb', { updatedAt: 7 }))
      )
      const request = { id: 1, op: 'list' as const, limit: 10 }
      const ts = projectAgentSessionDomainList(db, request)
      const rust = invokeAgentSessionDomainList(dbPath, request)
      expect(rust).toEqual(ts)
      if (!rust.ok) {
        throw new Error('unexpected projection error')
      }
      expect(rust.sessions[0]).toMatchObject({ sessionId: 'session-bbbbbbbb', background: true })
      expect(rust.sessions[0]?.tabId).toBeUndefined()
    } finally {
      db.close()
    }
  })

  it('keeps a resident projection session for refresh paging, changes and close', async () => {
    const { dbPath, db } = createFixtureDatabase()
    try {
      const session = new AgentSessionDomainRustSession({ databasePath: dbPath })
      try {
        const rows = await session.listPages({ limit: 5 })
        expect(rows).toHaveLength(14)
        expect(rows[0]?.sessionId).toBe('session-aaaaaaaa')
        const changes = await session.nextChanges(200, 'chg:5000:0')
        expect(changes.ok).toBe(true)
        const tsChanges = projectAgentSessionDomainList(db, {
          id: 1,
          op: 'changes',
          limit: 200,
          cursor: 'chg:5000:0'
        })
        expect(changes.sessions.map((row) => row.sessionId)).toEqual(
          tsChanges.ok ? tsChanges.sessions.map((row) => row.sessionId) : []
        )
      } finally {
        await session.close()
      }
      const missing = new AgentSessionDomainRustSession({
        databasePath: dbPath,
        executable: MISSING_BINARY
      })
      try {
        await expect(missing.listPages()).rejects.toThrow(AgentSessionDomainRustUnavailableError)
      } finally {
        await missing.dispose()
      }
    } finally {
      db.close()
    }
  })

  it('reads incremental changes through the cursor reader and fails closed on missing inputs', async () => {
    const { dbPath, db } = createFixtureDatabase()
    try {
      const reader = new AgentSessionDomainCursorReader(dbPath)
      const initial = reader.nextChanges(200)
      expect(initial.hasMore).toBe(false)
      expect(initial.nextCursor).toBe('chg:1200:13')
      expect(reader.currentCursor()).toBe('chg:1200:13')
      db.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)').run(
        'session-new-0001',
        JSON.stringify(
          persistedRecord('session-new-0001', {
            name: 'New',
            updatedAt: 2000,
            lastTurn: { state: 'settled', outcome: 'success', at: 1999 }
          })
        )
      )
      const next = reader.nextChanges(200)
      expect(next.sessions.map((row) => row.sessionId)).toContain('session-new-0001')
      expect(next.nextCursor).toBe('chg:2000:15')
      expect(reader.currentCursor()).toBe('chg:2000:15')
      expect(() => invokeAgentSessionDomainList(dbPath, { id: 1 }, MISSING_BINARY)).toThrow(
        AgentSessionDomainRustUnavailableError
      )
      const missingDb = join(tmpdir(), `tavro-missing-domain-${process.pid}.db`)
      expect(() => invokeAgentSessionDomainList(missingDb, { id: 1 })).toThrow(
        AgentSessionDomainRustUnavailableError
      )
    } finally {
      db.close()
    }
  })
})
