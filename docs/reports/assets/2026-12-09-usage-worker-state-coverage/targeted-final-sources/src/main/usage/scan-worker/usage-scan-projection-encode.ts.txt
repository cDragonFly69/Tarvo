import { createHash } from 'node:crypto'
import type { UsageScanProjectionBasis, UsageScanProjectionDelta } from './usage-scan-projection'

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function encodeUsageScanProjection<TSession extends { sessionId: string }, TDaily>(
  value: { sessions: TSession[]; dailyAggregates: TDaily[] },
  previous?: UsageScanProjectionBasis
): { sessions: TSession[]; dailyAggregates: TDaily[]; projection: UsageScanProjectionDelta } {
  const prior = new Map(previous?.sessions)
  const sessions: TSession[] = []
  const hashes: [string, string][] = []
  const seen = new Set<string>()
  for (const session of value.sessions) {
    if (seen.has(session.sessionId)) {
      throw new Error('Usage scan returned duplicate sessions.')
    }
    seen.add(session.sessionId)
    const hash = digest(session)
    hashes.push([session.sessionId, hash])
    if (prior.get(session.sessionId) !== hash) {
      sessions.push(session)
    }
  }
  const daily = digest(value.dailyAggregates)
  const reuseDaily = previous?.daily === daily
  return {
    sessions,
    dailyAggregates: reuseDaily ? [] : value.dailyAggregates,
    projection: { basis: { sessions: hashes, daily }, reuseDaily }
  }
}
