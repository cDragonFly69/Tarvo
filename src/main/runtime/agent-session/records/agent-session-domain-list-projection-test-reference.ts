/** Bounded TS reference projection for agent-session-domain.db session lists; Rust mirrors these rules for production reads. */

import type Database from '../../../sqlite/sync-database'
import {
  AGENT_SESSION_DOMAIN_LIST_DEFAULT_LIMIT,
  AGENT_SESSION_DOMAIN_LIST_MAX_LIMIT,
  AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES,
  type AgentSessionDomainListRequest,
  type AgentSessionDomainListResponse,
  type AgentSessionDomainListRow
} from './agent-session-domain-list-types'
import {
  aggregateRows,
  loadTabContext,
  parseChangesCursor,
  parseListCursor,
  projectRow,
  tableExists
} from './agent-session-domain-list-row-projection-test-reference'

export * from './agent-session-domain-list-types'

/** Bounded TS reference projection; tests compare its result to the Rust `agent-session-list` binary. */
export function projectAgentSessionDomainList(
  db: Database.Database,
  request: AgentSessionDomainListRequest = {}
): AgentSessionDomainListResponse {
  const id = request.id
  const op = request.op ?? 'list'
  if (op !== 'list' && op !== 'changes') {
    return {
      ...(id !== undefined ? { id } : {}),
      ok: false,
      error: `unsupported session list op: ${op}`
    }
  }
  const rawLimit = request.limit ?? AGENT_SESSION_DOMAIN_LIST_DEFAULT_LIMIT
  const limit = Math.min(AGENT_SESSION_DOMAIN_LIST_MAX_LIMIT, Math.max(1, Math.trunc(rawLimit)))
  if (!Number.isFinite(limit)) {
    return { ...(id !== undefined ? { id } : {}), ok: false, error: 'invalid session list limit' }
  }
  if (!tableExists(db, 'agent_session_records')) {
    return {
      ...(id !== undefined ? { id } : {}),
      ok: true,
      sessions: [],
      aggregate: aggregateRows([]),
      nextCursor: null,
      hasMore: false,
      limit,
      scannedRows: 0
    }
  }
  const tabs = loadTabContext(db)
  const fetchLimit = limit + 1
  const rawRows: {
    rowId: number
    eventUpdatedAt: number
    sessionId: string | null
    recordJson: string | null
    recordBytes: number
  }[] = []
  if (op === 'list') {
    const after = parseListCursor(request.cursor)
    if (after === null) {
      return { ...(id !== undefined ? { id } : {}), ok: false, error: 'invalid list cursor' }
    }
    for (const row of db
      .prepare(
        `SELECT rowid AS row_id,
                CASE WHEN typeof(session_id)='text' THEN session_id ELSE NULL END AS session_id,
                CASE WHEN typeof(record_json)='text' AND length(CAST(record_json AS BLOB)) <= ?
                     THEN record_json ELSE NULL END AS record_json,
                CASE WHEN typeof(record_json)='text'
                     THEN length(CAST(record_json AS BLOB)) ELSE -1 END AS record_bytes
         FROM agent_session_records
         WHERE rowid > ? ORDER BY rowid ASC LIMIT ?`
      )
      .all(AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES, after, fetchLimit)) {
      rawRows.push({
        rowId: Number(row.row_id),
        eventUpdatedAt: 0,
        sessionId: typeof row.session_id === 'string' ? row.session_id : null,
        recordJson: typeof row.record_json === 'string' ? row.record_json : null,
        recordBytes: Number(row.record_bytes)
      })
    }
  } else {
    const parsedCursor = parseChangesCursor(request.cursor)
    if (parsedCursor === null) {
      return { ...(id !== undefined ? { id } : {}), ok: false, error: 'invalid changes cursor' }
    }
    const [afterUpdated, afterRow] = parsedCursor
    for (const row of db
      .prepare(
        `SELECT row_id, event_updated_at, session_id, record_json, record_bytes FROM (
           SELECT rowid AS row_id,
             CASE WHEN typeof(session_id)='text' THEN session_id ELSE NULL END AS session_id,
             CASE WHEN typeof(record_json)='text' AND length(CAST(record_json AS BLOB)) <= ?
                  THEN record_json ELSE NULL END AS record_json,
             CASE WHEN typeof(record_json)='text'
                  THEN length(CAST(record_json AS BLOB)) ELSE -1 END AS record_bytes,
             CASE WHEN typeof(record_json)='text'
                  AND length(CAST(record_json AS BLOB)) <= ? THEN
               CASE WHEN json_valid(record_json)
                    AND json_type(record_json, '$.updatedAt') = 'integer' THEN
                 CASE WHEN json_extract(record_json, '$.updatedAt') BETWEEN 0 AND 9007199254740991
                      THEN json_extract(record_json, '$.updatedAt') ELSE 0 END
               ELSE 0 END
             ELSE 0 END AS event_updated_at
           FROM agent_session_records
         )
         WHERE event_updated_at > ? OR (event_updated_at = ? AND row_id > ?)
         ORDER BY event_updated_at ASC, row_id ASC LIMIT ?`
      )
      .all(
        AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES,
        AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES,
        afterUpdated,
        afterUpdated,
        afterRow,
        fetchLimit
      )) {
      rawRows.push({
        rowId: Number(row.row_id),
        eventUpdatedAt: Number(row.event_updated_at),
        sessionId: typeof row.session_id === 'string' ? row.session_id : null,
        recordJson: typeof row.record_json === 'string' ? row.record_json : null,
        recordBytes: Number(row.record_bytes)
      })
    }
  }
  const scannedRows = rawRows.length
  const hasMore = scannedRows > limit
  const page = rawRows.slice(0, limit)
  const sessions: AgentSessionDomainListRow[] = []
  let anchor: { rowId: number; eventUpdatedAt: number } | null = null
  for (const item of page) {
    if (item.sessionId !== null) {
      sessions.push(projectRow(item.sessionId, item.recordJson, item.recordBytes, tabs))
    }
    anchor = { rowId: item.rowId, eventUpdatedAt: item.eventUpdatedAt }
  }
  const nextCursor =
    op === 'changes'
      ? anchor
        ? `chg:${anchor.eventUpdatedAt}:${anchor.rowId}`
        : null
      : hasMore && anchor
        ? `list:${anchor.rowId}`
        : null
  return {
    ...(id !== undefined ? { id } : {}),
    ok: true,
    sessions,
    aggregate: aggregateRows(sessions),
    nextCursor,
    hasMore,
    limit,
    scannedRows
  }
}
