import type { UsageLogEntry } from '../../shared/agent-usage/analytics/usage-log-types'

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value))
    : {}
}

/** Context-window occupancy is never request consumption. Only complete turn accounting is summed. */
export function antigravityJournalUsageEvent(
  sessionId: string,
  itemId: string,
  payload: unknown
): UsageLogEntry | null {
  const item = record(payload)
  const body = record(item.body)
  if (
    body.kind !== 'turn' ||
    !['completed', 'interrupted', 'unverifiable'].includes(String(body.state))
  ) {
    return null
  }
  const timestamp = body.completedAt ?? item.observedAt
  if (typeof timestamp !== 'number' || !Number.isFinite(new Date(timestamp).getTime())) {
    return null
  }
  const usage = record(body.tokenUsage)
  const tokens = record(usage.tokens)
  const fields = ['inputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens', 'outputTokens']
  const measured =
    usage.scope === 'turn' &&
    fields.every(
      (key) =>
        typeof tokens[key] === 'number' &&
        Number.isSafeInteger(tokens[key]) &&
        Number(tokens[key]) >= 0
    )
  const value = (key: string): number | null => (measured ? Number(tokens[key]) : null)
  const inputTokens = value('inputTokens')
  const outputTokens = value('outputTokens')
  const cachedInputTokens = value('cacheReadInputTokens')
  const cacheWriteTokens = value('cacheCreationInputTokens')
  return {
    id: `${sessionId}:${itemId}`,
    provider: 'antigravity',
    sessionId,
    timestamp: new Date(timestamp).toISOString(),
    model: typeof usage.model === 'string' ? usage.model.slice(0, 256) : null,
    inputTokens,
    outputTokens,
    cachedInputTokens,
    cacheWriteTokens,
    totalTokens: measured
      ? Number(inputTokens) +
        Number(outputTokens) +
        Number(cachedInputTokens) +
        Number(cacheWriteTokens)
      : null,
    costUsd: null
  }
}
