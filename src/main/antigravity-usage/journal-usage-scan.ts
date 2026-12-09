import type { UsageLogEntry } from '../../shared/agent-usage/analytics/usage-log-types'
import { scanAntigravityJournalWithRust } from './rust-antigravity-usage'

type SessionProjection = { stamp: string; events: UsageLogEntry[] }

/** Journal writes commit epoch/last_sequence with their row changes; unchanged sessions need no payload reads. */
export class AntigravityJournalUsageScan {
  private sessions = new Map<string, SessionProjection>()

  async scan(dbPath: string, signal?: AbortSignal) {
    const knownStamps = new Map<string, string>()
    for (const [sessionId, projection] of this.sessions) {
      knownStamps.set(sessionId, projection.stamp)
    }
    const result = await scanAntigravityJournalWithRust(dbPath, knownStamps, { signal })
    const updatedById = new Map(
      result.updatedSessions.map((session) => [
        session.sessionId,
        { stamp: session.stamp, events: session.events }
      ])
    )
    const next = new Map<string, SessionProjection>()
    let scannedSessions = 0
    let reusedSessions = 0
    for (const sessionId of result.sessionOrder) {
      const updated = updatedById.get(sessionId)
      if (updated) {
        next.set(sessionId, updated)
        scannedSessions++
      } else {
        const previous = this.sessions.get(sessionId)
        if (previous) {
          next.set(sessionId, previous)
          reusedSessions++
        }
      }
    }
    this.sessions = next
    return {
      events: [...next.values()].flatMap((session) => session.events),
      scannedSessions,
      reusedSessions
    }
  }
}
