import { statSync } from 'node:fs'

export const MAX_SYNC_PAGES = 20
export const EMPTY_CHANGES_CURSOR = 'chg:0:0'

export function readDatabaseFileIdentity(path: string): string | null {
  try {
    const stat = statSync(path, { bigint: true })
    return `${stat.dev}:${stat.ino}`
  } catch {
    return null
  }
}

function parseChangesCursor(cursor: string): [number, number] | null {
  const match = /^chg:(0|[1-9]\d*):(0|[1-9]\d*)$/.exec(cursor)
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

export function isCursorRegression(previous: string, next: string): boolean {
  const before = parseChangesCursor(previous)
  const after = parseChangesCursor(next)
  if (!before || !after) {
    return true
  }
  return after[0] < before[0] || (after[0] === before[0] && after[1] < before[1])
}

export function isInvalidChangesCursorError(error: unknown): boolean {
  return error instanceof Error && /invalid changes cursor/i.test(error.message)
}

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}
