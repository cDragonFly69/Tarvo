import { describe, expect, it } from 'vitest'
import {
  buildTerminatedSessionFollowUpPrompt,
  clearQuotaReserveSessionTerminated,
  isQuotaReserveSessionTerminated,
  markQuotaReserveSessionTerminated
} from './quota-reserve-terminated-sessions'

describe('quota-reserve-terminated-sessions', () => {
  it('tracks termination per session and turn key, resetting automatically when a newer turn appears', () => {
    const sessionId = 'session-quota-term-1'
    clearQuotaReserveSessionTerminated(sessionId)

    expect(isQuotaReserveSessionTerminated(sessionId, 'turn-1')).toBe(false)

    markQuotaReserveSessionTerminated(sessionId, 'turn-1')
    expect(isQuotaReserveSessionTerminated(sessionId, 'turn-1')).toBe(true)
    expect(isQuotaReserveSessionTerminated(sessionId, 'turn-2')).toBe(false)
    expect(isQuotaReserveSessionTerminated(sessionId, null)).toBe(false)

    clearQuotaReserveSessionTerminated(sessionId)
    expect(isQuotaReserveSessionTerminated(sessionId, 'turn-1')).toBe(false)
  })

  it('combines preserved handoff memory with the new user prompt cleanly', () => {
    const combined = buildTerminatedSessionFollowUpPrompt(
      'Prior context summary',
      'Now implement feature B'
    )
    expect(combined).toContain('Prior context summary')
    expect(combined).toContain('The prior paused task was terminated by the user.')
    expect(combined).toContain('Now implement feature B')

    expect(buildTerminatedSessionFollowUpPrompt(null, '  Hello world  ')).toBe('Hello world')
  })
})
