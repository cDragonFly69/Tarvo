import type { ClaudeUsageAttributedTurn, ClaudeUsageLocationBreakdown } from './types'
import { longContextThresholdTokens } from './claude-model-pricing'
import { retainUsageEvent } from '../usage/reporting/range-query/usage-event-window'
import { claudeTurnFrame } from './claude-rollup-frames'
import { ClaudeMergeFrames } from './claude-merge-frames'
import {
  runClaudeRollups,
  type ClaudeRollups,
  type ClaudeReportRollups
} from './rust-claude-rollups'

export async function mergeClaudeUsageFiles(
  files: Iterable<ClaudeRollups>
): Promise<ClaudeRollups> {
  const retained = new Map<string, ClaudeUsageAttributedTurn[]>()
  const now = Date.now()
  function* frames(): Generator<Buffer> {
    const encoded = new ClaudeMergeFrames()
    for (const file of files) {
      for (const session of file.sessions) {
        const usageEvents = session.usageEvents
        if (usageEvents) {
          let events = retained.get(session.sessionId)
          if (!events) {
            events = []
            retained.set(session.sessionId, events)
          }
          for (const event of usageEvents) {
            if (retainUsageEvent(event.timestamp, now)) {
              events.push({ ...event })
            }
          }
        }
        encoded.session(session)
        if (encoded.hasFrames) {
          yield* encoded.drain()
        }
      }
      for (const daily of file.dailyAggregates) {
        encoded.daily(daily)
        if (encoded.hasFrames) {
          yield* encoded.drain()
        }
      }
    }
    yield* encoded.finish()
  }
  const result = await runClaudeRollups(frames(), 'sessions', true)
  for (const session of result.sessions) {
    const events = retained.get(session.sessionId)
    if (events) {
      session.usageEvents = events
    }
  }
  return { sessions: result.sessions, dailyAggregates: result.dailyAggregates }
}

export async function aggregateClaudeUsage(
  turns: Iterable<ClaudeUsageAttributedTurn>,
  projection: 'retained' | 'sessions' | 'daily' = 'retained',
  dayFor: (turn: ClaudeUsageAttributedTurn) => string = (turn) => turn.day,
  hourFor?: (turn: ClaudeUsageAttributedTurn) => string
): Promise<ClaudeReportRollups> {
  const now = Date.now()
  const retained = new Map<string, ClaudeUsageAttributedTurn[]>()
  function* frames(): Generator<object> {
    for (const turn of turns) {
      if (projection === 'retained' && retainUsageEvent(turn.timestamp, now)) {
        const events = retained.get(turn.sessionId)
        if (events) {
          events.push({ ...turn })
        } else {
          retained.set(turn.sessionId, [{ ...turn }])
        }
      }
      yield claudeTurnFrame(
        turn,
        longContextThresholdTokens(turn.model),
        dayFor(turn),
        hourFor?.(turn) ?? null
      )
    }
  }
  const result = await runClaudeRollups(frames(), projection)
  for (const session of result.sessions) {
    const events = retained.get(session.sessionId)
    if (events) {
      session.usageEvents = events
    }
  }
  return result
}

export function getSessionProjectLabel(locationBreakdown: ClaudeUsageLocationBreakdown[]): string {
  if (locationBreakdown.length === 0) {
    return 'Unknown location'
  }
  if (locationBreakdown.length === 1) {
    return locationBreakdown[0].projectLabel
  }
  return 'Multiple locations'
}
