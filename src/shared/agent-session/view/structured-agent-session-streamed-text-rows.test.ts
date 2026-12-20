import { expect, it } from 'vitest'
import { isStructuredAgentSessionThinking } from './structured-agent-session-live-turn'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import {
  noteStreamedTextDerivation,
  noteStreamedTextProjection,
  noteStreamedTextRevision,
  onlyStreamedTextChanged,
  projectionBesideStreamedText
} from './structured-agent-session-streamed-text-rows'

const reply = (text: string): AgentJournalRenderItem => ({
  itemId: 'reply',
  revision: 1,
  sequence: 1,
  observedAt: 1,
  body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text }] }
})

it('keeps reasoning live through an empty reply and invalidates the layout on first content', () => {
  const latestTurn = {
    itemId: 'turn',
    observedAt: 1,
    turn: { turnId: 'turn', state: 'running' as const }
  }
  const thought: AgentJournalRenderItem = {
    ...reply(''),
    itemId: 'thought',
    sequence: 0,
    body: { kind: 'message', role: 'reasoning', blocks: [{ type: 'text', text: 'Checking' }] }
  }
  const thinking = (text: string) =>
    isStructuredAgentSessionThinking({ items: [thought, reply(text)], latestTurn })
  expect(thinking('')).toBe(true)
  expect(onlyStreamedTextChanged(reply(''), reply('A'))).toBe(false)
  expect(thinking('A')).toBe(false)
  expect(onlyStreamedTextChanged(reply('A'), reply('AB'))).toBe(true)
})

it("gives a projection's consumers the first projection while only a reply's text grows", () => {
  const submissions: never[] = []
  const first = [reply('The reply')]
  const firstMessages = noteStreamedTextProjection(first, [submissions], [{ id: 'reply' }])
  const grown = [reply('The reply, and more of it')]
  noteStreamedTextRevision(grown, first)
  const grownMessages = noteStreamedTextProjection(grown, [submissions], [{ id: 'reply' }])
  expect(projectionBesideStreamedText(grownMessages)).toBe(firstMessages)
  const sent = noteStreamedTextProjection(grown, [[{ id: 'sent' }]], [{ id: 'reply' }])
  expect(projectionBesideStreamedText(sent)).toBe(sent)
})

it('keeps the link through each later stage built from a linked list', () => {
  const fold = (): void => {}
  const first = [reply('The reply')]
  const firstMessages = noteStreamedTextProjection(first, [], [{ id: 'reply' }])
  const firstFolded = noteStreamedTextDerivation(fold, firstMessages, [false], [{ id: 'reply' }])
  const grown = [reply('The reply, and more of it')]
  noteStreamedTextRevision(grown, first)
  const grownMessages = noteStreamedTextProjection(grown, [], [{ id: 'reply' }])
  const grownFolded = noteStreamedTextDerivation(fold, grownMessages, [false], [{ id: 'reply' }])
  expect(projectionBesideStreamedText(grownFolded)).toBe(firstFolded)
  // A stage whose own inputs changed is new structure.
  const regrouped = noteStreamedTextDerivation(fold, grownMessages, [true], [{ id: 'reply' }])
  expect(projectionBesideStreamedText(regrouped)).toBe(regrouped)
})

it("counts only a reply's or thought's text as streamed, never another block or a subagent row", () => {
  expect(onlyStreamedTextChanged(reply('The reply'), reply('The reply, and more'))).toBe(true)
  const subagent = (state: 'working' | 'completed'): AgentJournalRenderItem => ({
    itemId: 'child',
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: {
      kind: 'message',
      role: 'system',
      blocks: [
        { type: 'text', text: 'Helper' },
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only its type and state are read.
        { type: 'subagent', agentId: 'helper', state } as never
      ]
    }
  })
  // A child finishing revises its row in place, with the same block types.
  expect(onlyStreamedTextChanged(subagent('working'), subagent('completed'))).toBe(false)
  const withTool = (text: string, input: string): AgentJournalRenderItem => ({
    ...reply(text),
    body: {
      kind: 'message',
      role: 'assistant',
      blocks: [
        { type: 'text', text },
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only its content is compared.
        { type: 'tool_use', id: 'tool', name: 'Read', input: { file_path: input } } as never
      ]
    }
  })
  expect(onlyStreamedTextChanged(withTool('Reading', 'a.ts'), withTool('Reading', 'b.ts'))).toBe(
    false
  )
})
