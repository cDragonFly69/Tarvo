import { describe, expect, it } from 'vitest'
import { withHostToolCallDuration } from './agent-journal-tool-call-timing'
import type { AgentJournalToolCallItem } from './agent-session-journal-types'

const call = (
  state: AgentJournalToolCallItem['state'],
  extra: Partial<AgentJournalToolCallItem> = {}
): AgentJournalToolCallItem => ({ kind: 'tool-call', name: 'Bash', input: {}, state, ...extra })

describe('host-measured tool call time', () => {
  it('measures from the first sight of a running call to its end', () => {
    expect(
      withHostToolCallDuration(call('completed'), { body: call('running'), observedAt: 1000 }, 9200)
    ).toEqual(call('completed', { durationMs: 8200 }))
  })

  it("keeps the provider's own time, and a time already measured", () => {
    const reported = call('completed', { durationMs: 40 })
    expect(
      withHostToolCallDuration(reported, { body: call('running'), observedAt: 1000 }, 9200)
    ).toBe(reported)
    expect(
      withHostToolCallDuration(
        call('completed'),
        { body: call('completed', { durationMs: 8200 }), observedAt: 1000 },
        60_000
      )
    ).toEqual(call('completed', { durationMs: 8200 }))
  })

  it('claims no time for a call never seen running', () => {
    expect(withHostToolCallDuration(call('completed'), undefined, 9200)).toEqual(call('completed'))
    expect(
      withHostToolCallDuration(call('running'), { body: call('running'), observedAt: 1000 }, 9200)
    ).toEqual(call('running'))
  })
})
