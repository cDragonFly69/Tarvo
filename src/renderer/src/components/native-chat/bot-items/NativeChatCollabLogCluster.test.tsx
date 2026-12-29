// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'
import { NativeChatCollabLogCluster } from './NativeChatCollabLogCluster'
import { nativeChatBotItemNoteClusters } from './native-chat-bot-item-note-clusters'
import type { NativeChatTranscriptSlot } from '../conversation/slots/native-chat-transcript-slots'

vi.mock('../messages/rows/NativeChatMessageRow', () => ({
  MessageRow: ({ message }: { message: NativeChatMessage }) => (
    <div data-testid={`msg-row-${message.id}`}>{message.id}</div>
  )
}))

afterEach(cleanup)

function noteMessage(id: string): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    blocks: [],
    timestamp: 1_700_000_000_000,
    source: 'transcript',
    botItemNote: {
      noteId: id,
      by: 'bot',
      entries: [
        {
          event: 'status',
          uid: `item-${id}`,
          title: `Task ${id}`,
          status: 'waiting',
          to: 'waiting'
        }
      ]
    }
  } as unknown as NativeChatMessage
}

describe('NativeChatCollabLogCluster', () => {
  it('renders a single note directly without a collapse pill', () => {
    const { container } = render(
      <NativeChatCollabLogCluster
        notes={[noteMessage('n1')]}
        expandSignal={false}
        onScrollMessageToTop={() => {}}
      />
    )
    expect(container.querySelector('[data-collab-log-cluster]')).toBeNull()
    expect(container.querySelector('[data-testid="msg-row-n1"]')).not.toBeNull()
  })

  it('auto-collapses >= 2 consecutive collaboration logs and toggles expand/collapse on click', () => {
    const { container } = render(
      <NativeChatCollabLogCluster
        notes={[noteMessage('n1'), noteMessage('n2'), noteMessage('n3')]}
        expandSignal={false}
        onScrollMessageToTop={() => {}}
      />
    )
    const toggle = container.querySelector<HTMLButtonElement>('[data-collab-log-toggle]')
    expect(toggle).not.toBeNull()
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-collab-log-entries]')).toBeNull()

    fireEvent.click(toggle!)
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelectorAll('[data-testid^="msg-row-"]')).toHaveLength(3)

    fireEvent.click(toggle!)
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-collab-log-entries]')).toBeNull()
  })

  it('clusters consecutive quiet botItemNote and agentStart slots together', () => {
    const startMsg: NativeChatMessage = {
      id: 's1',
      role: 'assistant',
      blocks: [],
      timestamp: 1_700_000_000_001,
      source: 'transcript',
      agentStart: { agent: 'codex', title: 'Worker 1' }
    } as unknown as NativeChatMessage
    const slots = [
      { kind: 'message', message: noteMessage('n1'), drawsMessage: true, estimatedHeight: 28 },
      { kind: 'message', message: startMsg, drawsMessage: true, estimatedHeight: 28 }
    ] as unknown as NativeChatTranscriptSlot[]

    const clustered = nativeChatBotItemNoteClusters(slots)
    expect(clustered).toHaveLength(1)
    expect(
      (clustered[0] as { itemNotes?: NativeChatMessage[] }).itemNotes?.map((m) => m.id)
    ).toEqual(['n1', 's1'])
  })
})
