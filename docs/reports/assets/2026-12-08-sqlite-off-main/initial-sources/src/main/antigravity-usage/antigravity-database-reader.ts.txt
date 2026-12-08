// Ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7
// apps/server/src/provider/Drivers/antigravityUsageReader.ts (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.

import Database from '../sqlite/sync-database'
import { isConcreteAntigravityModel, rememberAntigravityModel } from './antigravity-model-ids'
import {
  decodeAntigravityMetadata,
  decodeProtobufFields,
  extractAntigravityUsageCandidates,
  nestedProtobuf,
  protobufTimestamp,
  TIMESTAMP_FIELDS,
  TRAJECTORY_FIELDS,
  type AntigravityMetadata
} from './antigravity-protobuf-usage'
import type { AntigravityDatabaseData } from './antigravity-usage-cache'

const GENERATION_PAGE_ROWS = 1
const STEP_PAGE_ROWS = 256

function asBlob(value: unknown): Uint8Array {
  if (!(value instanceof Uint8Array)) {
    throw new Error('Invalid Antigravity metadata blob')
  }
  return value
}

export function readAntigravityDatabase(
  filePath: string,
  sessionId: string,
  fallbackTimestamp: number
): AntigravityDatabaseData {
  const db = new Database(filePath, { readonly: true, fileMustExist: true, timeout: 100 })
  try {
    db.exec('BEGIN')
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => String(row.name))
    )
    if (!tables.has('gen_metadata') && !tables.has('steps')) {
      return null
    }
    const readMetadata = (
      query: string,
      pageRows: number,
      step: boolean
    ): { idx: number; entry: AntigravityMetadata }[] => {
      const statement = db.prepare(query)
      const entries: { idx: number; entry: AntigravityMetadata }[] = []
      let after = -Infinity
      while (true) {
        const rows = statement.all(after, pageRows)
        let lastRowId = after
        for (const row of rows) {
          if (typeof row.row_id === 'number') {
            lastRowId = row.row_id
          }
          const data = row.data
          if (step && data === null) {
            continue
          }
          if (typeof row.idx !== 'number') {
            throw new Error('Invalid Antigravity metadata idx')
          }
          entries.push({ idx: row.idx, entry: decodeAntigravityMetadata(asBlob(data), step) })
        }
        if (rows.length < pageRows) {
          break
        }
        after = lastRowId
      }
      return entries.sort((a, b) => a.idx - b.idx)
    }
    const generations = tables.has('gen_metadata')
      ? readMetadata(
          'SELECT rowid AS row_id, idx, data FROM gen_metadata WHERE rowid > ? ORDER BY rowid LIMIT ?',
          GENERATION_PAGE_ROWS,
          false
        )
      : []
    let trajectoryTimestamp: number | null = null
    if (tables.has('trajectory_metadata_blob')) {
      const rows = db.prepare('SELECT data FROM trajectory_metadata_blob').all()
      for (const row of rows) {
        if (trajectoryTimestamp !== null) {
          break
        }
        const message = decodeProtobufFields(asBlob(row.data), TRAJECTORY_FIELDS)
        trajectoryTimestamp = protobufTimestamp(nestedProtobuf(message, 2, TIMESTAMP_FIELDS))
      }
    }
    const steps = tables.has('steps')
      ? readMetadata(
          'SELECT rowid AS row_id, idx, metadata AS data FROM steps WHERE rowid > ? ORDER BY rowid LIMIT ?',
          STEP_PAGE_ROWS,
          true
        )
      : []
    const models = new Map<number, string | null>()
    for (const { entry } of [...generations, ...steps]) {
      if (entry.modelId > 0 && isConcreteAntigravityModel(entry.model)) {
        rememberAntigravityModel(models, entry.modelId, entry.model)
      }
    }
    return {
      candidates: extractAntigravityUsageCandidates(
        sessionId,
        generations,
        steps,
        trajectoryTimestamp,
        fallbackTimestamp
      ),
      models
    }
  } finally {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback errors on closed/unstarted transactions.
    }
    try {
      db.close()
    } catch {
      // Ignore close errors.
    }
  }
}
