import { describe, expect, it } from 'vitest'
import {
  AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
  agentSessionModelSelectionText,
  type AgentSessionModelSelection
} from '../../../agent-session/options/agent-session-model-selection'
import type { NativeChatMessage } from '../../native-chat-types'
import { nativeChatEventPlan } from '../events/native-chat-event-plan'
import {
  nativeChatRowsInDrawOrder,
  nativeChatTurnDrawOrder
} from '../turns/native-chat-turn-grouping'

function modelNotice(id: string, selection: AgentSessionModelSelection): NativeChatMessage {
  const text = agentSessionModelSelectionText(selection)
  return {
    id,
    role: 'system',
    source: 'transcript',
    timestamp: 1000,
    blocks: [
      {
        type: 'text',
        presentation: AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
        text,
        modelSelection: selection
      }
    ]
  }
}

function userMessage(
  id: string,
  text: string,
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage {
  return {
    id,
    role: 'user',
    source: 'transcript',
    timestamp: 1000,
    blocks: [{ type: 'text', text }],
    ...extra
  }
}

function assistantMessage(id: string, text: string): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    source: 'transcript',
    timestamp: 1000,
    blocks: [{ type: 'text', text }]
  }
}

const visibleIds = (rows: readonly NativeChatMessage[]): string[] =>
  rows.filter((row) => row.mergedInto === undefined).map((row) => row.id)

describe('deferred model-selection transcript notices', () => {
  const medium: AgentSessionModelSelection = {
    model: 'gemini-4-carbon',
    effort: 'medium',
    source: 'client'
  }
  const high: AgentSessionModelSelection = {
    model: 'gemini-4-carbon',
    effort: 'high',
    source: 'client'
  }

  it('hides trailing unsent model and effort switches until a message is sent', () => {
    const messages = [
      userMessage('u1', 'hello'),
      assistantMessage('a1', 'hi'),
      modelNotice('m-med', medium),
      modelNotice('m-high', high)
    ]
    const planned = nativeChatEventPlan(messages, {
      turnKeys: ['u1', 'u1', undefined, undefined],
      workers: []
    })
    expect(visibleIds(planned)).toEqual(['u1', 'a1'])

    const withQueuedOnly = [...messages, userMessage('u-queued', 'still queued', { queued: true })]
    const plannedQueued = nativeChatEventPlan(withQueuedOnly, {
      turnKeys: ['u1', 'u1', undefined, undefined, undefined],
      workers: []
    })
    expect(visibleIds(plannedQueued)).toEqual(['u1', 'a1', 'u-queued'])
  })

  it('collapses multiple pre-send switches into the single final selection when sent', () => {
    const messages = [
      modelNotice('m-med', medium),
      modelNotice('m-high', high),
      userMessage('u1', 'run with high'),
      assistantMessage('a1', 'done')
    ]
    const planned = nativeChatEventPlan(messages, {
      turnKeys: [undefined, undefined, 'u1', 'u1'],
      workers: []
    })
    expect(visibleIds(planned)).toEqual(['m-high', 'u1', 'a1'])
  })

  it('suppresses round-trip switches back to the already-displayed model and effort', () => {
    const messages = [
      modelNotice('m1', medium),
      userMessage('u1', 'turn 1'),
      assistantMessage('a1', 'reply 1'),
      modelNotice('m2', high),
      modelNotice('m3', medium),
      userMessage('u2', 'turn 2')
    ]
    const planned = nativeChatEventPlan(messages, {
      turnKeys: [undefined, 'u1', 'u1', undefined, undefined, 'u2'],
      workers: []
    })
    expect(visibleIds(planned)).toEqual(['m1', 'u1', 'a1', 'u2'])
  })

  it('holds mid-turn switches out of the running turn and places them above the next sent turn', () => {
    const inProgress = [
      userMessage('u1', 'turn 1'),
      assistantMessage('a1-part1', 'working'),
      modelNotice('m-high', high),
      assistantMessage('a1-part2', 'finished')
    ]
    const inProgressKeys = ['u1', 'u1', undefined, 'u1'] as const
    const inProgressOrder = nativeChatTurnDrawOrder(inProgress, inProgressKeys, new Set(['u1']))
    const drawnInProgress = nativeChatRowsInDrawOrder(inProgress, inProgressOrder)
    const drawnInProgressKeys = nativeChatRowsInDrawOrder(inProgressKeys, inProgressOrder)
    expect(
      visibleIds(
        nativeChatEventPlan(drawnInProgress, {
          turnKeys: drawnInProgressKeys,
          workers: []
        })
      )
    ).toEqual(['u1', 'a1-part1', 'a1-part2'])

    const nextSent = [...inProgress, userMessage('u2', 'turn 2')]
    const nextSentKeys = ['u1', 'u1', undefined, 'u1', 'u2'] as const
    const nextSentOrder = nativeChatTurnDrawOrder(nextSent, nextSentKeys, new Set(['u1', 'u2']))
    const drawnNextSent = nativeChatRowsInDrawOrder(nextSent, nextSentOrder)
    const drawnNextSentKeys = nativeChatRowsInDrawOrder(nextSentKeys, nextSentOrder)
    expect(
      visibleIds(
        nativeChatEventPlan(drawnNextSent, {
          turnKeys: drawnNextSentKeys,
          workers: []
        })
      )
    ).toEqual(['u1', 'a1-part1', 'a1-part2', 'm-high', 'u2'])
  })
})
