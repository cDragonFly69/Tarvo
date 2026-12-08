import { parentPort } from 'node:worker_threads'
import { chmod } from 'node:fs/promises'
import { join } from 'node:path'
import SyncDatabase from '../sqlite/sync-database'
import { withProfileStateWriteTransaction } from '../persistence/profile-state/database/profile-state-write-transaction'
import { assertRegularToolFile, privateToolDirectory } from './tavro-tool-files'
import type { ToolDatabaseRequest, ToolDatabaseResponse } from './tavro-tool-database-protocol'
import { installWorkerSendLedger } from '../worker-threads/worker-send-ledger'

installWorkerSendLedger('tavro-tool-database')
const opened = new Map<string, SyncDatabase>()
const schemas = new WeakMap<SyncDatabase, Set<string>>()

async function database(request: ToolDatabaseRequest): Promise<SyncDatabase> {
  if (!['image-studio.sqlite', 'chat-translation.sqlite'].includes(request.filename)) {
    throw new Error('Unsupported tool database.')
  }
  const root = await privateToolDirectory(join(request.profileDirectory, 'tavro-tools'))
  const path = join(root, request.filename)
  const current = opened.get(path)
  if (current) {
    return current
  }
  await Promise.all(
    ['', '-wal', '-shm', '-journal'].map((suffix) => assertRegularToolFile(path + suffix, true))
  )
  const db = new SyncDatabase(path)
  try {
    await chmod(path, 0o600)
    db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA trusted_schema = OFF'
    )
    opened.set(path, db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

async function handle(request: ToolDatabaseRequest): Promise<ToolDatabaseResponse> {
  try {
    if (request.statements.length > 64) {
      throw new Error('Tool database batch exceeds its limit.')
    }
    const db = await database(request)
    let initialized = schemas.get(db)
    if (!initialized) {
      initialized = new Set()
      schemas.set(db, initialized)
    }
    if (!initialized.has(request.schema)) {
      db.exec(request.schema)
      initialized.add(request.schema)
    }
    if (request.operation === 'all') {
      if (request.statements.length !== 1) {
        throw new Error('Tool database read requires one query.')
      }
      const statement = request.statements[0]
      return {
        id: request.id,
        ok: true,
        rows: db.prepare(statement.sql).all(...(statement.parameters ?? []))
      }
    }
    if (request.operation !== 'write') {
      throw new Error('Unknown tool database operation.')
    }
    withProfileStateWriteTransaction(db, () => {
      for (const statement of request.statements) {
        const result = db.prepare(statement.sql).run(...(statement.parameters ?? []))
        if (
          statement.requireChanges !== undefined &&
          Number(result.changes) !== statement.requireChanges
        ) {
          throw new Error(statement.conflict ?? 'Tool database write precondition changed.')
        }
      }
    })
    return { id: request.id, ok: true, rows: [] }
  } catch (error) {
    return {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

if (!parentPort) {
  throw new Error('Tool database worker requires a parent port.')
}
const port = parentPort
let tail = Promise.resolve()
port.on('message', (request: ToolDatabaseRequest) => {
  tail = tail.then(async () => {
    const response = await handle(request)
    try {
      port.postMessage(response)
    } catch {
      port.postMessage({
        id: request.id,
        ok: false,
        error: 'Tool database completion could not be serialized.'
      })
    }
  })
})
port.on('close', () => {
  for (const db of opened.values()) {
    db.close()
  }
  opened.clear()
})
