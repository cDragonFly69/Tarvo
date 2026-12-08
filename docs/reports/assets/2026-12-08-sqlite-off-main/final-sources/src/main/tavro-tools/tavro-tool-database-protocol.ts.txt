import type { SQLInputValue, SQLOutputValue } from 'node:sqlite'

export type ToolDatabaseRow = Record<string, SQLOutputValue>
export type ToolDatabaseStatement = {
  sql: string
  parameters?: SQLInputValue[]
  requireChanges?: number
  conflict?: string
}
export type ToolDatabaseRequest = {
  id: number
  profileDirectory: string
  filename: string
  schema: string
  operation: 'all' | 'write'
  statements: ToolDatabaseStatement[]
}
export type ToolDatabaseResponse =
  | { id: number; ok: true; rows: ToolDatabaseRow[] }
  | { id: number; ok: false; error: string }

export type ToolDatabasePort = {
  all(sql: string, parameters?: SQLInputValue[]): Promise<ToolDatabaseRow[]>
  get(sql: string, parameters?: SQLInputValue[]): Promise<ToolDatabaseRow | undefined>
  write(statements: ToolDatabaseStatement[]): Promise<void>
}
