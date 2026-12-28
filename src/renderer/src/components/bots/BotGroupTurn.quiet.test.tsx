// @vitest-environment happy-dom
import { createRef } from 'react'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import type { BotGroupTurn as Turn } from '../../../../shared/bots/bot-group'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { BotGroupTurn } from './BotGroupTurn'
import { BotGroupTranscriptRows } from './bot-group-transcript-rows'

afterEach(cleanup)

function row(itemId: string, sequence: number, body: AgentJournalItemBody): AgentJournalRenderItem {
  return {
    itemId,
    revision: 1,
    body,
    sequence,
    observedAt: 1_000 + sequence,
    turnScope: { kind: 'turn', turnItemId: 'turn-1' }
  }
}

/** A member's turn in a group room: the mail that opened it, then the member's final words. */
function renderMemberTurn(state: 'running' | 'completed', words: string): HTMLElement {
  const turn: Turn = {
    operationId: 'mail-op',
    botId: 'bot-1',
    botName: 'Triage',
    avatar: null,
    agent: 'claude',
    sessionId: 'bot-group-member-1',
    mailbox: true,
    frozenItems: [
      row('turn-1', 0, {
        kind: 'turn',
        turnId: 'provider-turn',
        state,
        userItemId: 'mail',
        startedAt: 1_000,
        outcome: state === 'completed' ? 'success' : undefined,
        completedAt: state === 'completed' ? 3_000 : undefined
      }),
      row('mail', 1, {
        kind: 'message',
        role: 'user',
        blocks: [{ type: 'text', text: 'Item ITEM-1 changed.' }]
      }),
      row('answer', 2, {
        kind: 'message',
        role: 'assistant',
        blocks: [{ type: 'text', text: words }]
      })
    ]
  }
  return render(
    <TooltipProvider>
      <BotGroupTurn
        hostId="local"
        turn={turn}
        files={null}
        roomLinks={{ onLinkClick: undefined, request: () => {}, rootRef: createRef() }}
        roomRows={new BotGroupTranscriptRows()}
        tabId="room-tab"
        isVisible
        onStop={() => {}}
        onReply={() => {}}
        scrollMessageToTop={() => {}}
      />
    </TooltipProvider>
  ).container
}

it("draws a member's quiet result as its bot chat does, never its marker", () => {
  const note = renderMemberTurn('completed', 'Moved ITEM-1 to done.\n\nNO_REPLY')
  expect(note.textContent).toContain('Moved ITEM-1 to done.')
  expect(note.textContent).not.toContain('NO_REPLY')
  cleanup()
  expect(renderMemberTurn('running', 'NO_REPLY').textContent).not.toContain('NO_REPLY')
  cleanup()
  expect(renderMemberTurn('completed', 'NO_REPLY').textContent).not.toContain('NO_REPLY')
  cleanup()
  expect(renderMemberTurn('completed', 'Done, see ITEM-1.').textContent).toContain(
    'Done, see ITEM-1.'
  )
})

it('does not treat a /compact-prefixed group post as a silent compact command or compacting state', () => {
  const ownerMessage: NativeChatMessage = {
    id: 'group-msg-1',
    role: 'user',
    blocks: [{ type: 'text', text: '/compact 是什么意思？请解释这个命令' }],
    timestamp: 1_000,
    source: 'transcript'
  }
  const runningTurn: Turn = {
    operationId: 'group-op-1',
    botId: 'bot-1',
    botName: 'Helper',
    avatar: null,
    agent: 'claude',
    sessionId: 'bot-group-member-1',
    frozenItems: [
      row('turn-1', 0, {
        kind: 'turn',
        turnId: 'provider-turn',
        state: 'running',
        userItemId: 'prompt-1',
        startedAt: 1_000
      }),
      row('prompt-1', 1, {
        kind: 'message',
        role: 'user',
        blocks: [{ type: 'text', text: '/compact 是什么意思？请解释这个命令' }]
      })
    ]
  }
  const { container: runningContainer, unmount } = render(
    <TooltipProvider>
      <BotGroupTurn
        hostId="local"
        turn={runningTurn}
        ownerMessage={ownerMessage}
        files={null}
        roomLinks={{ onLinkClick: undefined, request: () => {}, rootRef: createRef() }}
        roomRows={new BotGroupTranscriptRows()}
        tabId="room-tab"
        isVisible
        onStop={() => {}}
        onReply={() => {}}
        scrollMessageToTop={() => {}}
      />
    </TooltipProvider>
  )
  expect(runningContainer.querySelector('[data-thinking-orb-phase="compacting"]')).toBeNull()
  expect(runningContainer.textContent).not.toContain('Compacting the conversation')
  unmount()

  const settledTurn: Turn = {
    ...runningTurn,
    frozenItems: [
      row('turn-1', 0, {
        kind: 'turn',
        turnId: 'provider-turn',
        state: 'completed',
        userItemId: 'prompt-1',
        startedAt: 1_000,
        outcome: 'success',
        completedAt: 4_000
      }),
      row('prompt-1', 1, {
        kind: 'message',
        role: 'user',
        blocks: [{ type: 'text', text: '/compact 是什么意思？请解释这个命令' }]
      }),
      row('answer-1', 2, {
        kind: 'message',
        role: 'assistant',
        blocks: [{ type: 'text', text: '/compact 用于压缩当前会话上下文。' }]
      })
    ]
  }
  const { container: settledContainer } = render(
    <TooltipProvider>
      <BotGroupTurn
        hostId="local"
        turn={settledTurn}
        ownerMessage={ownerMessage}
        files={null}
        roomLinks={{ onLinkClick: undefined, request: () => {}, rootRef: createRef() }}
        roomRows={new BotGroupTranscriptRows()}
        tabId="room-tab"
        isVisible
        onStop={() => {}}
        onReply={() => {}}
        scrollMessageToTop={() => {}}
      />
    </TooltipProvider>
  )
  expect(settledContainer.querySelector('[data-native-chat-turn-status="settled"]')).not.toBeNull()
  expect(settledContainer.textContent).toContain('/compact 用于压缩当前会话上下文。')
})

it('keeps the expand bar on a group turn when folded ordinary system prose accompanies a compaction divider', () => {
  const turn: Turn = {
    operationId: 'group-compact-sys',
    botId: 'bot-1',
    botName: 'Helper',
    avatar: null,
    agent: 'antigravity',
    sessionId: 'bot-group-member-1',
    frozenItems: [
      row('turn-1', 0, {
        kind: 'turn',
        turnId: 'provider-turn',
        state: 'completed',
        userItemId: 'prompt-1',
        startedAt: 1_000,
        outcome: 'success',
        completedAt: 5_000
      }),
      row('sys-notice', 1, {
        kind: 'message',
        role: 'system',
        blocks: [{ type: 'text', text: 'Important provider notice' }]
      }),
      row('compacted', 2, {
        kind: 'message',
        role: 'system',
        blocks: [{ type: 'text', text: 'Context compacted', presentation: 'compaction' }]
      })
    ]
  }
  const { container } = render(
    <TooltipProvider>
      <BotGroupTurn
        hostId="local"
        turn={turn}
        files={null}
        roomLinks={{ onLinkClick: undefined, request: () => {}, rootRef: createRef() }}
        roomRows={new BotGroupTranscriptRows()}
        tabId="room-tab"
        isVisible
        onStop={() => {}}
        onReply={() => {}}
        scrollMessageToTop={() => {}}
      />
    </TooltipProvider>
  )
  expect(container.textContent).toContain('Context compacted')
  expect(container.textContent).not.toContain('Important provider notice')
  const toggle = container.querySelector('button[data-native-chat-turn-status="settled"]')
  expect(toggle).not.toBeNull()
  fireEvent.click(toggle!)
  expect(container.textContent).toContain('Important provider notice')
})
