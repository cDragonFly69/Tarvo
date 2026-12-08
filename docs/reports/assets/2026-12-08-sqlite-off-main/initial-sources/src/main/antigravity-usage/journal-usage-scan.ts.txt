import type Database from '../sqlite/sync-database'
import type { UsageLogEntry } from '../../shared/agent-usage/analytics/usage-log-types'
import { antigravityJournalUsageEvent } from './journal-usage-event'

type SessionProjection = { stamp: string; events: UsageLogEntry[] }

/** Journal writes commit epoch/last_sequence with their row changes; unchanged sessions need no payload reads. */
export class AntigravityJournalUsageScan {
  private sessions = new Map<string, SessionProjection>()

  scan(db: Database.Database) {
    const next = new Map<string, SessionProjection>()
    let scannedSessions = 0
    let reusedSessions = 0
    db.exec('BEGIN')
    try {
      const catalog = db
        .prepare(`SELECT session.session_id,state.epoch,state.last_sequence
        FROM agent_session_records session LEFT JOIN journal_chat_state state USING(session_id)
        WHERE json_extract(session.record_json,'$.provider')=?`)
        .all('antigravity')
      const read = db.prepare(`SELECT item_id,payload_json FROM journal_items
        WHERE session_id=? AND kind='turn' AND root=1 ORDER BY revision ASC`)
      for (const session of catalog) {
        const id = String(session.session_id)
        const stamp = JSON.stringify([session.epoch, session.last_sequence])
        const previous = this.sessions.get(id)
        if (previous?.stamp === stamp) {
          next.set(id, previous)
          reusedSessions++
          continue
        }
        const events = new Map<string, UsageLogEntry>()
        for (const row of read.all(id)) {
          const event = antigravityJournalUsageEvent(
            id,
            String(row.item_id),
            JSON.parse(String(row.payload_json))
          )
          if (event) {
            events.set(event.id, event)
          }
        }
        next.set(id, { stamp, events: [...events.values()] })
        scannedSessions++
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    this.sessions = next
    return {
      events: [...next.values()].flatMap((session) => session.events),
      scannedSessions,
      reusedSessions
    }
  }
}
