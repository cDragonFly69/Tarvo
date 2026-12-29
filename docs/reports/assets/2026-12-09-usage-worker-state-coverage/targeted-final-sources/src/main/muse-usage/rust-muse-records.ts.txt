import type { MuseUsageParseContext } from './types'

export type MuseRawBatch = {
  kind: 'museBatch'
  context: MuseUsageParseContext
  tailContext: MuseUsageParseContext | null
  events: {
    index: number
    lineIndex: number
    eventKey: string
    timestamp: string
    cwd: string | null
  }[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isContext(value: unknown): value is MuseUsageParseContext {
  return (
    isObject(value) &&
    typeof value.sessionId === 'string' &&
    (value.cwd === null || typeof value.cwd === 'string') &&
    (value.currentModel === null || typeof value.currentModel === 'string')
  )
}

export function decodeMuseRawBatch(
  value: unknown,
  count: number,
  partialTail: boolean
): MuseRawBatch {
  if (
    !isObject(value) ||
    value.kind !== 'museBatch' ||
    !isContext(value.context) ||
    !Array.isArray(value.events) ||
    (value.tailContext !== null && !isContext(value.tailContext)) ||
    (partialTail ? value.tailContext === null : value.tailContext !== null)
  ) {
    throw new Error('Invalid Rust Muse batch context.')
  }
  let previousLine = -1
  const events: MuseRawBatch['events'] = []
  for (const row of value.events) {
    if (
      !isObject(row) ||
      row.index !== events.length ||
      typeof row.lineIndex !== 'number' ||
      !Number.isInteger(row.lineIndex) ||
      row.lineIndex < 0 ||
      row.lineIndex < previousLine ||
      row.lineIndex >= count ||
      typeof row.eventKey !== 'string' ||
      row.eventKey.length === 0 ||
      typeof row.timestamp !== 'string' ||
      row.timestamp.length === 0 ||
      (row.cwd !== null && typeof row.cwd !== 'string')
    ) {
      throw new Error('Invalid Rust Muse record identity or ordering.')
    }
    events.push({
      index: events.length,
      lineIndex: row.lineIndex,
      eventKey: row.eventKey,
      timestamp: row.timestamp,
      cwd: row.cwd
    })
    previousLine = row.lineIndex
  }
  return { kind: 'museBatch', context: value.context, tailContext: value.tailContext, events }
}
