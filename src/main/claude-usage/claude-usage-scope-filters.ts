import type {
  ClaudeUsageRange,
  ClaudeUsageScope
} from '../../shared/agent-usage/analytics/claude-usage-types'
import type { ClaudeUsagePersistedState } from './types'
import { aggregateClaudeUsage } from './usage-aggregation'
import { usageEventsInWindow } from '../usage/reporting/range-query/usage-event-window'
import {
  getLocalUsageDay,
  getUsageRangeCutoff
} from '../usage/reporting/range-query/usage-calendar-range'

export function getFilteredDaily(
  state: ClaudeUsagePersistedState,
  scope: ClaudeUsageScope,
  range: ClaudeUsageRange
) {
  if (range === '24h') {
    return aggregateClaudeUsage(usageEventsInWindow(state.sessions, scope), 'daily').dailyAggregates
  }
  const cutoff = getUsageRangeCutoff(range)
  return state.dailyAggregates.filter((entry) => {
    if (cutoff && entry.day < cutoff) {
      return false
    }
    if (scope === 'tavro' && entry.worktreeId === null) {
      return false
    }
    return true
  })
}

export function getFilteredSessions(
  state: ClaudeUsagePersistedState,
  scope: ClaudeUsageScope,
  range: ClaudeUsageRange
) {
  if (range === '24h') {
    return aggregateClaudeUsage(usageEventsInWindow(state.sessions, scope), 'sessions').sessions
  }
  const cutoff = getUsageRangeCutoff(range)
  return state.sessions.filter((session) => {
    // Match daily aggregates using local calendar days to avoid UTC boundary mismatches.
    const day = getLocalUsageDay(session.lastTimestamp)
    if (!day) {
      return false
    }
    if (cutoff && day < cutoff) {
      return false
    }
    if (scope === 'tavro') {
      return session.locationBreakdown.some((entry) => entry.worktreeId !== null)
    }
    return true
  })
}
