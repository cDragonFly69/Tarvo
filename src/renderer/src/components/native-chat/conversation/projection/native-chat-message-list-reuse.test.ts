import { expect, it } from 'vitest'
import { noteRevisedInPlace } from '../../../../../../shared/agent-session/view/revised-in-place-lists'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { createNativeChatMessageListProjection } from './native-chat-message-list-projection'

const toolMessage = (index: number, done = false): NativeChatMessage => ({
  id: `tool-${index}`,
  role: 'assistant',
  timestamp: 20_000 + index,
  source: 'transcript',
  journalPosition: { sequence: 20_002 + index, index: 0 },
  blocks: done
    ? [
        {
          type: 'tool-call',
          name: 'Read',
          input: { path: `file-${index}` },
          callId: `call-${index}`,
          state: 'completed'
        },
        { type: 'tool-result', output: `result ${index}`, callId: `call-${index}` }
      ]
    : [
        {
          type: 'tool-call',
          name: 'Read',
          input: { path: `file-${index}` },
          callId: `call-${index}`,
          state: 'running'
        }
      ]
})

const head: NativeChatMessage = {
  id: 'head',
  role: 'assistant',
  timestamp: 10_000,
  source: 'transcript',
  journalPosition: { sequence: 10_001, index: 0 },
  blocks: [{ type: 'text', text: 'Working' }]
}

function freshProjection(messages: readonly NativeChatMessage[]): NativeChatMessage[] {
  return createNativeChatMessageListProjection()([...messages], null).conversation
}

it('keeps incremental reuse in parity with a full projection through appends and revisions', () => {
  const project = createNativeChatMessageListProjection()
  let input: NativeChatMessage[] = [head]
  let previous = project(input, null)
  expect(previous.conversation).toEqual(freshProjection(input))
  for (let index = 0; index < 200; index += 1) {
    const running = toolMessage(index)
    const nextInput = [...input, running]
    const next = project(nextInput, null)
    expect(next.conversation).toEqual(freshProjection(nextInput))
    input = nextInput
    previous = next
    const done = toolMessage(index, true)
    const revised = input.slice()
    revised[revised.length - 1] = done
    noteRevisedInPlace(revised, input, [revised.length - 1])
    const afterRevision = project(revised, null)
    expect(afterRevision.conversation).toEqual(freshProjection(revised))
    input = revised
    previous = afterRevision
  }
  expect(previous.conversation).toHaveLength(1)
})

it('invalidates cleanly on history rewrites, clears, and switching back to an earlier session', () => {
  const project = createNativeChatMessageListProjection()
  const sessionA = [head, toolMessage(0), toolMessage(1)]
  const first = project(sessionA, null)
  expect(first.conversation).toEqual(freshProjection(sessionA))
  const rewritten = [
    { ...head, blocks: [{ type: 'text' as const, text: 'Rewritten' }] },
    toolMessage(0, true)
  ]
  expect(project(rewritten, null).conversation).toEqual(freshProjection(rewritten))
  expect(project([], null).conversation).toEqual([])
  const back = project(sessionA, null)
  expect(back.conversation).toEqual(freshProjection(sessionA))
})
