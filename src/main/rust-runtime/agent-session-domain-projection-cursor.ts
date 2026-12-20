import { stat } from 'node:fs/promises'

export const MAX_SYNC_PAGES = 20
export const EMPTY_CHANGES_CURSOR = 'chg:0:0'

export async function readDatabaseFileIdentity(path: string): Promise<string | null> {
  try {
    const info = await stat(path, { bigint: true })
    return `${info.dev}:${info.ino}`
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return null
    }
    throw error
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
