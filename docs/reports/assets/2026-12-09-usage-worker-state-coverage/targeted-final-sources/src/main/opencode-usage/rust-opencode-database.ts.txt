import { createRustUsageAccumulator } from '../usage/rollups/rust-usage-aggregation'
import {
  attributeUsageEvent,
  type UsageEventAttribution
} from '../usage/worktree-attribution/usage-event-attribution'
import type { UsageWorktreeResolver } from '../usage/worktree-attribution/usage-worktree-resolver'
import type { OpenCodeUsageMetric } from './opencode-usage-aggregation'
import type { OpenCodeUsageAttributedEvent } from './types'

type DatabaseEvent = {
  index: number
  sessionId: string
  timestamp: string
  cwd: string | null
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseBatch(value: unknown): { done: boolean; events: DatabaseEvent[] } {
  if (
    !record(value) ||
    value.kind !== 'opencodeBatch' ||
    typeof value.done !== 'boolean' ||
    !Array.isArray(value.events)
  ) {
    throw new Error('Invalid Rust OpenCode batch response.')
  }
  if (
    value.events.length > 2048 ||
    (value.done && value.events.length !== 0) ||
    (!value.done && value.events.length === 0)
  ) {
    throw new Error('Invalid Rust OpenCode batch size.')
  }
  const events: DatabaseEvent[] = []
  for (const item of value.events) {
    if (
      !record(item) ||
      item.index !== events.length ||
      typeof item.sessionId !== 'string' ||
      typeof item.timestamp !== 'string' ||
      !(typeof item.cwd === 'string' || item.cwd === null)
    ) {
      throw new Error('Invalid Rust OpenCode event identity.')
    }
    events.push({
      index: events.length,
      sessionId: item.sessionId,
      timestamp: item.timestamp,
      cwd: item.cwd
    })
  }
  return { done: value.done, events }
}

export async function readOpenCodeDatabaseWithRust(
  dbPath: string,
  resolveWorktree: UsageWorktreeResolver,
  claimSession?: (sessionId: string) => boolean
) {
  const accumulator = createRustUsageAccumulator<OpenCodeUsageAttributedEvent, OpenCodeUsageMetric>(
    'opencode',
    'retained',
    { sqliteDatabase: dbPath }
  )
  const claimedBySessionId = new Map<string, boolean>()
  let hasDeferredClaims = false
  try {
    for (;;) {
      const batch = parseBatch(await accumulator.nextDatabaseBatch())
      if (batch.done) {
        break
      }
      const attributions: (UsageEventAttribution & { index: number })[] = []
      for (const event of batch.events) {
        let owned = claimedBySessionId.get(event.sessionId)
        if (owned === undefined) {
          owned = claimSession ? claimSession(event.sessionId) : true
          claimedBySessionId.set(event.sessionId, owned)
        }
        if (!owned) {
          hasDeferredClaims = true
          continue
        }
        const attributed = attributeUsageEvent(event, resolveWorktree)
        if (attributed) {
          attributions.push(attributed)
        }
      }
      await accumulator.attributeRawRecords(attributions)
    }
    return {
      ...(await accumulator.finalize()),
      ownedSessionIds: [...claimedBySessionId].filter(([, owned]) => owned).map(([id]) => id),
      hasDeferredClaims
    }
  } finally {
    await accumulator.abort()
  }
}
