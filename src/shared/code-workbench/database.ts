import { isReadOnlyQuery } from '../vendor/openidea/features/database/sql/readOnly'
import { lex } from '../vendor/openidea/features/database/sql/lexer'
export type Driver = 'sqlite' | 'postgres' | 'mysql'
export type Connection =
  | { driver: 'sqlite'; id: string }
  | {
      driver: 'postgres' | 'mysql'
      host: string
      port: number
      database: string
      user: string
      password: string
    }
export type Result = { columns: string[]; rows: string[][] }
export type DatabaseApi = {
  pick: () => Promise<{ id: string; name: string } | null>
  query: (connection: Connection, sql: string) => Promise<Result>
}
export const catalog = {
  sqlite: "SELECT name FROM sqlite_schema WHERE type IN ('table','view') ORDER BY name",
  postgres:
    'SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name',
  mysql:
    'SELECT table_name FROM information_schema.tables WHERE table_schema=database() ORDER BY table_name'
}
export function inspectTable(driver: Driver, name: string, structure: boolean) {
  const q = driver === 'mysql' ? '`' : '"'
  const table = q + name.split(q).join(q + q) + q
  return `SELECT * FROM ${table}${structure ? ' LIMIT 0' : ' LIMIT 100'}`
}
export function validateQuery(driver: Driver, sql: string) {
  if (
    typeof sql !== 'string' ||
    sql.length > 65536 ||
    sql.includes('\0') ||
    sql.includes('/*!') ||
    sql.includes('/*M!')
  ) {
    throw new Error('Invalid SQL')
  }
  const { tokens } = lex(sql, driver)
  if (tokens.at(-1)?.text === ';') {
    tokens.pop()
  }
  if (
    tokens[0]?.upper !== 'SELECT' ||
    !isReadOnlyQuery(tokens, driver) ||
    tokens.some((token) => token.text === ';')
  ) {
    throw new Error('Single SELECT required')
  }
  return sql.slice(0, tokens.at(-1)!.to)
}
