import type { RowDataPacket } from 'mysql2'
import { DatabaseSync, constants } from 'node:sqlite'
import { validateQuery, type Connection, type Result } from '../../shared/code-workbench/database'
export type Query = { connection: Connection; sql: string; file?: string }
function result(columns: string[], rows: Iterable<unknown>): Result {
  const data: string[][] = []
  let budget = 2_000_000
  for (const row of rows) {
    if (!Array.isArray(row)) {
      throw new Error('Unexpected database row')
    }
    const values = row.map((value) =>
      value === null
        ? 'NULL'
        : value instanceof Uint8Array
          ? `[${value.length} bytes]`
          : typeof value === 'object'
            ? JSON.stringify(value)
            : String(value)
    )
    for (const value of values) {
      budget -= value.length
    }
    if (budget < 0) {
      throw new Error('Result too large')
    }
    data.push(values)
    if (data.length === 200) {
      break
    }
  }
  return { columns, rows: data }
}
export async function executeQuery({ connection: c, sql, file }: Query): Promise<Result> {
  const select = validateQuery(c.driver, sql)
  if (c.driver === 'sqlite') {
    if (!file) {
      throw new Error('Missing database')
    }
    const db = new DatabaseSync(file, { readOnly: true, allowExtension: false })
    try {
      db.exec('PRAGMA trusted_schema=OFF')
      const allowed = new Set([
        constants.SQLITE_READ,
        constants.SQLITE_SELECT,
        constants.SQLITE_FUNCTION,
        constants.SQLITE_RECURSIVE
      ])
      db.setAuthorizer((action) =>
        allowed.has(action) ? constants.SQLITE_OK : constants.SQLITE_DENY
      )
      const stmt = db.prepare(select)
      stmt.setReadBigInts(true)
      stmt.setReturnArrays(true)
      return result(
        stmt.columns().map((col) => col.name + (col.type ? ` · ${col.type}` : '')),
        stmt.iterate()
      )
    } finally {
      db.close()
    }
  }
  if (
    !['postgres', 'mysql'].includes(c.driver) ||
    ![c.host, c.user, c.password, c.database].every(
      (v) => typeof v === 'string' && v.length > 0 && v.length <= 1024 && !v.includes('\0')
    ) ||
    !/^[a-zA-Z0-9.-]+$/.test(c.host) ||
    !Number.isInteger(c.port) ||
    c.port < 1 ||
    c.port > 65535
  ) {
    throw new Error('Invalid connection')
  }
  const { host, user, password, database, port } = c
  const options = {
    host,
    user,
    password,
    database,
    port,
    ssl: { rejectUnauthorized: true, verifyIdentity: true }
  }
  const limited = `SELECT * FROM (${select}\n) AS tavro_result LIMIT 200`
  if (c.driver === 'postgres') {
    const { Client, types } = await import('pg')
    const client = new Client({
      ...options,
      connectionTimeoutMillis: 5000,
      statement_timeout: 8000
    })
    try {
      await client.connect()
      await client.query('BEGIN READ ONLY')
      const response = await client.query({ text: limited, rowMode: 'array', name: 'tcode-select' })
      const names = new Map<number, string>(
        Object.entries(types.builtins).map(([name, id]) => [Number(id), name])
      )
      return result(
        response.fields.map((f) => `${f.name} · ${names.get(f.dataTypeID) ?? f.dataTypeID}`),
        response.rows
      )
    } finally {
      await client.end()
    }
  }
  const mysql = await import('mysql2/promise')
  const client = await mysql.createConnection({
    ...options,
    flags: ['-LOCAL_FILES'],
    connectTimeout: 5000,
    rowsAsArray: true,
    multipleStatements: false
  })
  try {
    await client.query('START TRANSACTION READ ONLY')
    const [rows, fields] = await client.execute<RowDataPacket[][]>(limited)
    return result(
      fields.map((f) => `${f.name} · ${mysql.Types[f.type!]}`),
      rows
    )
  } finally {
    client.destroy()
  }
}
