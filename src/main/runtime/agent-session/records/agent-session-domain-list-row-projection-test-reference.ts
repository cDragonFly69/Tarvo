/** Classification, tabs and cursor rules mirrored one-for-one by the Rust session-list projection. */

import type Database from '../../../sqlite/sync-database'
import { loadAgentSessionStoreRecordRow } from './agent-session-record-rows'
import type { AgentSessionStoreState } from './agent-session-store-state'
import {
  agentSessionConversationView,
  type AgentSessionConversationView
} from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import {
  AGENT_SESSION_DOMAIN_LIST_MAX_BACKGROUND_BYTES,
  AGENT_SESSION_DOMAIN_LIST_MAX_BACKGROUND_IDS,
  AGENT_SESSION_DOMAIN_LIST_MAX_CURSOR_BYTES,
  AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES,
  AGENT_SESSION_DOMAIN_LIST_MAX_TAB_ROWS,
  type AgentSessionDomainListAggregate,
  type AgentSessionDomainListLastTurn,
  type AgentSessionDomainListRow,
  type AgentSessionDomainListStatus
} from './agent-session-domain-list-types'

type TabContext = {
  recorded: boolean
  tabBySession: Map<string, { tabId: string; position: number }>
  background: Set<string>
}

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/

function isAgentSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value)
}

function isSurfaceTabId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 512 &&
    !value.includes(':') &&
    !value.startsWith('web-terminal-')
  )
}

export function tableExists(db: Database.Database, name: string): boolean {
  return Boolean(
    db
      .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
      .get(name)
  )
}

export function metaValue(db: Database.Database, key: string): string | null {
  if (!tableExists(db, 'agent_session_store_meta')) {
    return null
  }
  const row = db
    .prepare(
      "SELECT CASE WHEN typeof(value)='text' THEN value ELSE NULL END AS value FROM agent_session_store_meta WHERE key = ? LIMIT 1"
    )
    .get(key)
  return typeof row?.value === 'string' ? row.value : null
}

export function loadTabContext(db: Database.Database): TabContext {
  const recorded = metaValue(db, 'session_tabs_recorded') !== null
  const tabBySession = new Map<string, { tabId: string; position: number }>()
  if (recorded && tableExists(db, 'agent_session_tabs')) {
    const seenTabs = new Set<string>()
    let index = 0
    for (const row of db
      .prepare(
        `SELECT CASE WHEN typeof(tab_id)='text' THEN tab_id ELSE NULL END AS tab_id,
                CASE WHEN typeof(session_id)='text' THEN session_id ELSE NULL END AS session_id
         FROM agent_session_tabs ORDER BY position ASC, rowid ASC LIMIT ?`
      )
      .all(AGENT_SESSION_DOMAIN_LIST_MAX_TAB_ROWS)) {
      const tabId = row.tab_id
      const sessionId = row.session_id
      if (!isSurfaceTabId(tabId) || !isAgentSessionId(sessionId)) {
        continue
      }
      if (seenTabs.has(tabId) || tabBySession.has(sessionId)) {
        continue
      }
      seenTabs.add(tabId)
      tabBySession.set(sessionId, { tabId, position: index })
      index += 1
    }
  }
  const background = new Set<string>()
  const raw = metaValue(db, 'background_sessions')
  if (
    raw !== null &&
    Buffer.byteLength(raw, 'utf8') <= AGENT_SESSION_DOMAIN_LIST_MAX_BACKGROUND_BYTES
  ) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(0, AGENT_SESSION_DOMAIN_LIST_MAX_BACKGROUND_IDS)) {
          if (typeof item === 'string' && item.length <= 512) {
            background.add(item)
          }
        }
      }
    } catch {
      // Unreadable background metadata means no background-marked rows, matching Rust.
    }
  }
  return { recorded, tabBySession, background }
}

export function parseListCursor(cursor: string | undefined): number | null {
  if (cursor === undefined) {
    return 0
  }
  if (cursor.length > AGENT_SESSION_DOMAIN_LIST_MAX_CURSOR_BYTES) {
    return null
  }
  const match = /^list:(\d+)$/.exec(cursor)
  if (!match) {
    return null
  }
  const value = Number(match[1])
  return Number.isSafeInteger(value) ? value : null
}

export function parseChangesCursor(cursor: string | undefined): [number, number] | null {
  if (cursor === undefined) {
    return [0, 0]
  }
  if (cursor.length > AGENT_SESSION_DOMAIN_LIST_MAX_CURSOR_BYTES) {
    return null
  }
  const match = /^chg:(\d+):(\d+)$/.exec(cursor)
  if (!match) {
    return null
  }
  const updated = Number(match[1])
  const rowId = Number(match[2])
  if (!Number.isSafeInteger(updated) || !Number.isSafeInteger(rowId)) {
    return null
  }
  return [updated, rowId]
}

function emptyState(): AgentSessionStoreState {
  return {
    records: new Map(),
    operations: new Map(),
    retiredClaimKeys: [],
    unreadableRecords: new Map(),
    sessionTabs: null
  }
}

function statusAndUnread(
  lastTurn: AgentSessionDomainListLastTurn | undefined,
  readable: boolean
): { status: AgentSessionDomainListStatus; unread: boolean } {
  if (!readable) {
    return { status: 'unreadable', unread: false }
  }
  if (!lastTurn) {
    return { status: 'idle', unread: false }
  }
  if (lastTurn.state === 'open') {
    return { status: 'working', unread: false }
  }
  switch (lastTurn.outcome) {
    case 'success':
      return { status: 'done', unread: true }
    case 'failure':
      return { status: 'failed', unread: true }
    case 'cancellation':
    case 'interruption':
      return { status: 'interrupted', unread: false }
    case 'unconfirmed':
      return { status: 'unconfirmed', unread: false }
    default:
      return { status: 'idle', unread: false }
  }
}

function projectLastTurn(
  view: AgentSessionConversationView
): AgentSessionDomainListLastTurn | undefined {
  const turn = view.lastTurn
  if (!turn) {
    return undefined
  }
  return {
    state: turn.state,
    ...(turn.outcome !== undefined ? { outcome: turn.outcome } : {}),
    at: turn.at,
    ...(turn.prompt !== undefined ? { prompt: turn.prompt } : {}),
    ...(turn.reply !== undefined ? { reply: turn.reply } : {})
  }
}

export type ClassifiedRow =
  | { readable: true; view: AgentSessionConversationView }
  | { readable: false; reason: string }

function classifyStoredRow(sessionId: string, recordJson: string | null): ClassifiedRow {
  const state = emptyState()
  try {
    loadAgentSessionStoreRecordRow(state, sessionId, recordJson, false)
    const record = state.records.get(sessionId)
    return record
      ? { readable: true, view: agentSessionConversationView(record) }
      : {
          readable: false,
          reason: state.unreadableRecords.get(sessionId)?.reason ?? 'unsupported_schema'
        }
  } catch {
    return { readable: false, reason: 'current_shape_invalid' }
  }
}

export function projectRow(
  sessionId: string,
  recordJson: string | null,
  recordBytes: number,
  tabs: TabContext
): AgentSessionDomainListRow {
  const base: AgentSessionDomainListRow = {
    sessionId,
    readable: false,
    createdAt: 0,
    updatedAt: 0,
    neverStarted: false,
    background: false,
    status: 'unreadable',
    unread: false
  }
  const classified: ClassifiedRow =
    recordBytes < 0
      ? { readable: false, reason: 'unsupported_schema' }
      : recordBytes > AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES
        ? { readable: false, reason: 'record_too_large' }
        : classifyStoredRow(sessionId, recordJson)
  let row: AgentSessionDomainListRow
  if (classified.readable) {
    const { view } = classified
    const lastTurn = projectLastTurn(view)
    const { status, unread } = statusAndUnread(lastTurn, true)
    const forkedFromPlainName = view.forkedFrom?.plainName === true ? (true as const) : undefined
    row = {
      ...base,
      readable: true,
      provider: view.provider,
      ...(view.conversationName !== undefined ? { conversationName: view.conversationName } : {}),
      ...(view.conversationNameSource === 'user'
        ? { conversationNameSource: 'user' as const }
        : {}),
      location: { ...view.location },
      createdAt: view.createdAt,
      updatedAt: view.updatedAt,
      ...(lastTurn ? { lastTurn } : {}),
      ...(view.sleptAt !== undefined ? { sleptAt: view.sleptAt } : {}),
      neverStarted: view.neverStarted,
      ...(view.forkedFrom ? { forkedFromSessionId: view.forkedFrom.sessionId } : {}),
      ...(forkedFromPlainName ? { forkedFromPlainName } : {}),
      status,
      unread
    }
  } else {
    row = { ...base, unreadableReason: classified.reason }
  }
  const tab = tabs.tabBySession.get(sessionId)
  if (tab) {
    row.tabId = tab.tabId
    row.tabPosition = tab.position
  }
  if (tabs.recorded) {
    row.background = tabs.background.has(sessionId)
  }
  return row
}

export function aggregateRows(
  rows: readonly AgentSessionDomainListRow[]
): AgentSessionDomainListAggregate {
  const statusCounts = {
    idle: 0,
    working: 0,
    done: 0,
    failed: 0,
    interrupted: 0,
    unconfirmed: 0,
    unreadable: 0
  }
  let readable = 0
  let unreadable = 0
  let unread = 0
  for (const row of rows) {
    if (row.readable) {
      readable += 1
    } else {
      unreadable += 1
    }
    if (row.unread) {
      unread += 1
    }
    statusCounts[row.status] += 1
  }
  return { total: rows.length, readable, unreadable, unread, statusCounts }
}
