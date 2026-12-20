import { expect, it, vi } from 'vitest'
import { readCompletedTranslationReply, waitForTranslationReply } from './translation-journal-read'

const journal = vi.hoisted(() => ({ item: vi.fn(), itemBody: vi.fn() }))
vi.mock('../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({
    deps: { store: { getConversation: () => ({ location: { executionHostId: 'local' } }) } },
    journalReads: async () => journal
  })
}))

it('waits for a successful journal commit but never substitutes a newer reply', async () => {
  const request = { id: 'translation', sessionId: 'session', itemId: 'reply', revision: 2 }
  const item = {
    revision: 2,
    turnScope: { kind: 'turn', turnItemId: 'turn' },
    body: {
      kind: 'message',
      role: 'assistant',
      state: 'completed',
      blocks: [{ type: 'text', text: 'Hello' }]
    }
  }
  journal.item.mockResolvedValue(item)
  journal.itemBody
    .mockResolvedValueOnce({ kind: 'turn', state: 'running' })
    .mockResolvedValue({ kind: 'turn', state: 'completed', outcome: 'success' })
  expect(await waitForTranslationReply(request)).toBe('Hello')
  journal.itemBody.mockResolvedValueOnce({ kind: 'turn', state: 'completed', outcome: 'failed' })
  expect(await waitForTranslationReply(request)).toBeNull()
  journal.item.mockResolvedValue({ ...item, revision: 3 })
  expect(await readCompletedTranslationReply(request)).toBeNull()
  expect(await waitForTranslationReply(request)).toBeNull()
})
