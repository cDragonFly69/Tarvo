import { describe, expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '../../native-chat-types'
import { nativeChatLiveLine } from './native-chat-live-line'

function row(
  id: string,
  role: NativeChatMessage['role'],
  blocks: NativeChatBlock[],
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage {
  return { id, role, source: 'transcript', timestamp: 1000, blocks, ...extra }
}

const text = (value: string): NativeChatBlock => ({ type: 'text', text: value })
const prompt = row('u', 'user', [text('Fix the login page')])
const ranTests = row('t', 'assistant', [
  { type: 'tool-call', callId: 'c', name: 'bash', input: {}, state: 'completed' },
  { type: 'tool-result', callId: 'c', output: 'ok' }
])

function stage(...messages: NativeChatMessage[]) {
  return nativeChatLiveLine({
    draws: true,
    thinking: false,
    messages: [prompt, ...messages],
    inLiveWorkingTurn: () => true
  })?.stage
}

describe('live stage', () => {
  it('tells waiting, replying and the gap between steps apart', () => {
    expect(stage()).toEqual({ kind: 'waiting' })
    expect(stage(ranTests, row('a', 'assistant', [text('Fixed. The')]))).toEqual({
      kind: 'replying',
      since: 1000
    })
    expect(stage(ranTests)).toEqual({ kind: 'between', since: null })
    expect(
      stage(row('a', 'assistant', [text('On it.')], { state: 'completed', completedAt: 3000 }))
    ).toEqual({ kind: 'between', since: 3000 })
  })

  it('reports a retry only while nothing newer has arrived', () => {
    const retry = row('r', 'system', [
      {
        type: 'text',
        text: 'Retrying',
        failure: { kind: 'providerRetrying', retry: { attempt: 2, maxRetries: 5 } }
      }
    ])
    expect(stage(retry)).toEqual({ kind: 'retrying', rowId: 'r', attempt: 2, maxRetries: 5 })
    expect(stage(retry, ranTests)).toEqual({ kind: 'between', since: null })
  })

  it("times the running call from its own row, not the turn's start", () => {
    const line = nativeChatLiveLine({
      draws: true,
      thinking: false,
      messages: [
        prompt,
        row(
          't',
          'assistant',
          [{ type: 'tool-call', callId: 'c', name: 'bash', input: {}, state: 'running' }],
          { timestamp: 9000 }
        )
      ],
      inLiveWorkingTurn: () => true
    })
    expect(line?.activeTool?.since).toBe(9000)
  })
})
