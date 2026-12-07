import { describe, expect, it } from 'vitest'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission,
  AgentJournalTurnItem
} from '../../../agent-session/journal/agent-session-journal-types'
import {
  agentJournalItemKey,
  agentJournalSubmissionKey
} from '../../../agent-session/journal/agent-session-journal-item-key'
import { structuredAgentSessionStopNoteIdentity } from '../../../agent-session/view/structured-agent-session-stop-note-identity'
import {
  latestNativeChatPausedTurn,
  NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE,
  nativeChatPausedContinueText
} from './native-chat-paused-turn'
import { latestNativeChatUsageLimitCut } from './native-chat-usage-limit-cut'
import { agentSessionFailureFact } from '../../../agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../agent-session/failures/agent-session-failure-words'

const turnId = 'turn-paused'

it('recognizes retry cancellation thread notes only beside their confirmed cancelled turn', () => {
  const threadStop: AgentJournalRenderItem = { ...stop, turnScope: { kind: 'thread' } }
  expect(latestNativeChatPausedTurn([threadStop, turn('interrupted', 'cancellation')], [])).toBe(
    turnId
  )
  expect(latestNativeChatPausedTurn([threadStop, turn('running')], [])).toBeNull()
  expect(latestNativeChatPausedTurn([threadStop, turn('completed', 'failure')], [])).toBeNull()
  expect(
    latestNativeChatPausedTurn([threadStop, request, turn('interrupted', 'cancellation')], [])
  ).toBeNull()
  expect(
    latestNativeChatPausedTurn(
      [
        threadStop,
        turn('completed'),
        { ...turn('interrupted', 'cancellation'), itemId: 'new-turn' }
      ],
      []
    )
  ).toBeNull()
})

it('offers Resume when manually stopped before the provider opened a turn', () => {
  const stoppedBeforeStart: AgentJournalRenderItem = {
    ...stop,
    turnScope: { kind: 'thread' }
  }
  expect(latestNativeChatPausedTurn([request, stoppedBeforeStart], [])).toBe(
    stoppedBeforeStart.itemId
  )
  expect(
    latestNativeChatPausedTurn(
      [turn('completed', 'success'), request, stoppedBeforeStart],
      [submission({ dispatchState: 'rejected', handoverRecorded: true })]
    )
  ).toBe(stoppedBeforeStart.itemId)
  expect(
    latestNativeChatPausedTurn(
      [turn('completed', 'success'), request],
      [submission({ dispatchState: 'rejected', handoverRecorded: true })]
    )
  ).toBe(request.itemId)
  expect(
    latestNativeChatPausedTurn(
      [turn('completed', 'success'), request],
      [
        submission({
          dispatchState: 'rejected',
          rejection: agentSessionFailureFact('cancelled')
        })
      ]
    )
  ).toBe(request.itemId)
  expect(
    nativeChatPausedContinueText(
      [turn('completed', 'success'), request],
      [
        submission({
          dispatchState: 'rejected',
          rejection: agentSessionFailureFact('cancelled')
        })
      ],
      request.itemId
    )
  ).toBe('Continue')
  expect(
    nativeChatPausedContinueText(
      [turn('completed', 'success'), request, stoppedBeforeStart],
      [],
      stoppedBeforeStart.itemId
    )
  ).toBe('Continue')
  expect(nativeChatPausedContinueText([turn('completed', 'cancellation'), stop], [], turnId)).toBe(
    NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE
  )
  expect(latestNativeChatPausedTurn([stoppedBeforeStart, request], [])).toBeNull()
  expect(
    latestNativeChatPausedTurn(
      [request, stoppedBeforeStart],
      [submission({ dispatchState: 'pending' })]
    )
  ).toBeNull()
})
const stop: AgentJournalRenderItem = {
  itemId: agentJournalItemKey(structuredAgentSessionStopNoteIdentity(turnId)),
  revision: 1,
  sequence: 2,
  observedAt: 2,
  turnScope: { kind: 'turn', turnItemId: turnId },
  body: { kind: 'status', text: 'Cancellation requested.' }
}

function turn(
  state: AgentJournalTurnItem['state'],
  outcome?: AgentJournalTurnItem['outcome']
): AgentJournalRenderItem {
  return {
    itemId: turnId,
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: { kind: 'turn', turnId, state, ...(outcome ? { outcome } : {}) }
  }
}

function submission(overrides: Partial<AgentJournalSubmission>): AgentJournalSubmission {
  return {
    clientMessageId: 'continue',
    fence: 1,
    payloadFingerprint: 'fingerprint',
    dispatchState: 'pending',
    providerItemId: null,
    reason: null,
    submittedAt: 3,
    resolvedAt: null,
    ...overrides
  }
}

const request: AgentJournalRenderItem = {
  itemId: agentJournalSubmissionKey('continue'),
  revision: 1,
  sequence: 3,
  observedAt: 3,
  body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'Continue' }] }
}

describe('confirmed pause continuation', () => {
  it('requires a confirmed end and a personal stop in that root turn', () => {
    expect(latestNativeChatPausedTurn([turn('completed', 'cancellation'), stop], [])).toBe(turnId)
    expect(latestNativeChatPausedTurn([turn('interrupted'), stop], [])).toBe(turnId)
    expect(latestNativeChatPausedTurn([turn('running', 'cancellation'), stop], [])).toBeNull()
    expect(latestNativeChatPausedTurn([turn('unverifiable', 'cancellation'), stop], [])).toBeNull()
    expect(latestNativeChatPausedTurn([turn('completed', 'success'), stop], [])).toBeNull()
    expect(latestNativeChatPausedTurn([turn('completed', 'failure'), stop], [])).toBeNull()
    expect(latestNativeChatPausedTurn([turn('completed', 'cancellation')], [])).toBeNull()
    expect(
      latestNativeChatPausedTurn([turn('interrupted'), { ...stop, agentId: 'child' }], [])
    ).toBeNull()
    expect(
      latestNativeChatPausedTurn(
        [turn('interrupted'), { ...stop, turnScope: { kind: 'turn', turnItemId: 'older' } }],
        []
      )
    ).toBeNull()
  })

  it('never duplicates a send unless the host proves that it was not handed over', () => {
    const rows = [turn('completed', 'cancellation'), stop, request]
    for (const dispatchState of ['pending', 'accepted', 'unknown', 'rejected'] as const) {
      expect(latestNativeChatPausedTurn(rows, [submission({ dispatchState })])).toBeNull()
    }
    expect(
      latestNativeChatPausedTurn(rows, [
        submission({ dispatchState: 'rejected', handoverRecorded: true })
      ])
    ).toBe(turnId)
    expect(
      latestNativeChatPausedTurn(rows, [
        submission({ dispatchState: 'rejected', handoverRecorded: true, handedOverAt: 4 })
      ])
    ).toBeNull()
    expect(
      latestNativeChatPausedTurn(rows, [
        submission({
          dispatchState: 'rejected',
          rejection: agentSessionFailureFact('usageReserveReached', { neverReachedAgent: true })
        })
      ])
    ).toBe(turnId)
    expect(
      latestNativeChatPausedTurn([turn('completed', 'cancellation'), stop], [submission({})])
    ).toBeNull()
    expect(latestNativeChatPausedTurn(rows, [])).toBeNull()
  })

  it('offers quota recovery only after a confirmed reserve pause', () => {
    const reserve: AgentJournalRenderItem = {
      ...stop,
      itemId: 'reserve',
      body: {
        kind: 'status',
        ...agentSessionFailureWords(
          agentSessionFailureFact('usageReserveReached', {
            usageLimit: { window: 'weekly', resetsAt: 100 }
          }),
          { agentName: 'Codex', provider: 'codex', surface: 'row' }
        )
      }
    }
    for (const paused of [
      turn('completed', 'failure'),
      turn('completed', 'cancellation'),
      turn('interrupted')
    ]) {
      expect(latestNativeChatPausedTurn([paused, reserve], [])).toBe(turnId)
      expect(latestNativeChatUsageLimitCut([paused, reserve], [])).toEqual({
        turnItemId: turnId,
        resetsAt: 100,
        reserve: true,
        turnEndedAt: undefined
      })
    }
    expect(latestNativeChatPausedTurn([turn('running'), reserve], [])).toBeNull()
    expect(latestNativeChatPausedTurn([turn('unverifiable'), reserve], [])).toBeNull()
    expect(latestNativeChatPausedTurn([turn('completed', 'success'), reserve], [])).toBeNull()
    for (const unfinished of [
      turn('running', 'cancellation'),
      turn('unverifiable', 'failure'),
      turn('completed', 'success')
    ]) {
      expect(latestNativeChatUsageLimitCut([unfinished, reserve], [])).toBeNull()
    }
    expect(latestNativeChatUsageLimitCut([turn('completed', 'cancellation'), stop], [])).toBeNull()
  })
})
