import { expect, test } from 'vitest'
import type { AgentJournalRenderItem } from '../../../agent-session/journal/agent-session-journal-types'
import { noteRevisedInPlace } from '../../../agent-session/view/revised-in-place-lists'
import { createStructuredQuestionProjection } from './structured-agent-question-projection'

// 2026-12-04 performance audit: one tool-output revision compared every row in the receipt stream.
test('a journal revision reads only its named row when updating question receipts', () => {
  let reads = 0
  const observe = (rows: AgentJournalRenderItem[]) =>
    new Proxy(rows, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          reads += 1
        }
        return Reflect.get(target, key, receiver)
      }
    })
  const items = observe(
    Array.from({ length: 64 }, (_, index): AgentJournalRenderItem => ({
      itemId: `row-${index}`,
      revision: 0,
      sequence: index + 1,
      observedAt: index,
      body: { kind: 'tool-call', name: 'Bash', input: { command: 'fixture' }, state: 'running' }
    }))
  )
  const stream = createStructuredQuestionProjection().stream()
  const previous = stream(items)
  const next = items.slice()
  next[63] = {
    ...items[63]!,
    revision: 1,
    body: { kind: 'tool-call', name: 'Bash', input: { command: 'fixture' }, state: 'completed' }
  }
  const revised = observe(next)
  noteRevisedInPlace(revised, items, [63])
  reads = 0
  const projected = stream(revised)
  expect(reads).toBe(2)
  expect(projected.messages).toHaveLength(64)
  expect(projected.messages[63]?.id).toBe('row-63')
  expect(projected.receipts).toBe(previous.receipts)
})
