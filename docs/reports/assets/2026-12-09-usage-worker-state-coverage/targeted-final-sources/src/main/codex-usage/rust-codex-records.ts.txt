import type { JsonlRawLineAtOffset } from '../usage/source-input/jsonl/jsonl-line-offsets'
import type { CodexUsageParseContext } from './types'

type CodexBatch = {
  kind: 'codexBatch'
  context: CodexUsageParseContext
  tailContext: CodexUsageParseContext | null
  events: { index: number; eventKey: string; timestamp: string; cwd: string | null }[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isContext(value: unknown): value is CodexUsageParseContext {
  if (!isObject(value) || typeof value.sessionId !== 'string') {
    return false
  }
  for (const field of ['sessionCwd', 'currentCwd', 'currentModel']) {
    if (value[field] !== null && typeof value[field] !== 'string') {
      return false
    }
  }
  if (
    value.currentTurnId !== undefined &&
    value.currentTurnId !== null &&
    typeof value.currentTurnId !== 'string'
  ) {
    return false
  }
  if (
    value.totalOnlyBaselinePending !== undefined &&
    typeof value.totalOnlyBaselinePending !== 'boolean'
  ) {
    return false
  }
  if (value.previousTotals === null) {
    return true
  }
  if (!isObject(value.previousTotals)) {
    return false
  }
  const totals = value.previousTotals
  return [
    'inputTokens',
    'cachedInputTokens',
    'outputTokens',
    'reasoningOutputTokens',
    'totalTokens'
  ].every((key) => typeof totals[key] === 'number' && Number.isFinite(totals[key]))
}

function validateBatch(
  value: unknown,
  count: number,
  partialTail: boolean
): asserts value is CodexBatch {
  if (
    !isObject(value) ||
    value.kind !== 'codexBatch' ||
    !isContext(value.context) ||
    !Array.isArray(value.events) ||
    (partialTail ? !isContext(value.tailContext) : value.tailContext !== null)
  ) {
    throw new Error('Invalid Rust Codex batch context or tail checkpoint.')
  }
  let previousIndex = -1
  for (const row of value.events) {
    if (
      !isObject(row) ||
      typeof row.index !== 'number' ||
      !Number.isInteger(row.index) ||
      row.index <= previousIndex ||
      row.index >= count ||
      typeof row.eventKey !== 'string' ||
      typeof row.timestamp !== 'string' ||
      row.timestamp.length === 0 ||
      (row.cwd !== null && typeof row.cwd !== 'string')
    ) {
      throw new Error('Invalid Rust Codex batch record or event ordering.')
    }
    previousIndex = row.index
  }
}

export async function parseRustCodexBatch(
  parser: {
    parseRawBatch(
      lines: readonly Buffer[],
      context: CodexUsageParseContext,
      partialTail: boolean
    ): Promise<unknown>
  },
  rows: JsonlRawLineAtOffset[],
  context: CodexUsageParseContext
): Promise<CodexBatch> {
  const partialTail = !rows.at(-1)!.terminated
  const result = await parser.parseRawBatch(
    rows.map((row) => row.raw),
    context,
    partialTail
  )
  validateBatch(result, rows.length, partialTail)
  return result
}
