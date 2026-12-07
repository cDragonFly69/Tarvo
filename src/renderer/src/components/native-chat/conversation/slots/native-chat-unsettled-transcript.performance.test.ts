import { expect, test } from 'vitest'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { buildNativeChatTranscript } from './native-chat-transcript-slots'

// 2026-12-04 production profile: histories without settled turns derived every row's unused fold facts.
test('a transcript without settled turns does not derive turn-fold facts', () => {
  let foldFactReads = 0
  const messages: NativeChatMessage[] = Array.from({ length: 64 }, (_, index) => ({
    id: `row-${index}`,
    role: 'assistant',
    source: 'transcript',
    timestamp: index,
    blocks: [{ type: 'text', text: `Reply ${index}` }],
    get goalCheckAnswer() {
      foldFactReads += 1
      return undefined
    }
  }))
  const transcript = buildNativeChatTranscript({
    messages,
    turnKeys: messages.map(() => 'turn'),
    liveTurnKey: 'turn',
    receipts: new Map(),
    turnStatuses: { active: null, completedByTurn: {} },
    turnDiffs: new Map(),
    expandedTurnKeys: new Set(),
    isWorking: true,
    lifecycleWorking: true
  })
  expect(foldFactReads).toBe(0)
  expect(transcript.slots).toHaveLength(64)
  expect(transcript.slots.at(-1)).toMatchObject({
    kind: 'message',
    message: { id: 'row-63' },
    folded: false,
    latestResponse: true
  })
})
