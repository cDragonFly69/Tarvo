// @vitest-environment happy-dom
import { cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatTurnActivityLine } from '../../messages/reasoning/NativeChatTurnActivityLine'
import { MessageRow } from '../../messages/rows/NativeChatMessageRow'
import {
  NativeChatTranscriptRow,
  type NativeChatTranscriptRowContext
} from '../../messages/rows/NativeChatTranscriptRow'
import { nativeChatSlotKey } from './native-chat-transcript-slot-selection'
import { buildNativeChatTranscript } from './native-chat-transcript-slots'
import { useNativeChatTranscriptSlots } from './use-native-chat-transcript-slots'

afterEach(cleanup)

function rowContext(
  overrides: Partial<NativeChatTranscriptRowContext> = {}
): NativeChatTranscriptRowContext {
  return {
    turnBot: { name: 'Tavro Bot', src: null, outfit: null, fallback: 'TB', showName: false },
    expandSignal: false,
    revealedDiff: null,
    taskListPredecessors: new Map(),
    expandedTurnIds: new Set(),
    onToggleExpandedTurn: () => {},
    onScrollMessageToTop: () => {},
    readerAtEnd: () => true,
    onRevealDiff: () => {},
    ...overrides
  }
}

function userRow(
  id: string,
  text: string,
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage {
  return {
    id,
    role: 'user',
    blocks: [{ type: 'text', text }],
    timestamp: 1000,
    source: 'transcript',
    ...extra
  }
}

function compactionDivider(id: string): NativeChatMessage {
  return {
    id,
    role: 'system',
    blocks: [{ type: 'text', text: 'Context compacted', presentation: 'compaction' }],
    timestamp: 2000,
    source: 'transcript'
  }
}

describe('compact turn transcript slots and rendering', () => {
  it('hides /compact user bubble and blank worked-for turn bar, leaving only the compaction divider (live and history replay)', () => {
    for (const compactUser of [
      userRow('compact-live', '/compact', { command: { name: 'compact' } }),
      userRow('compact-replay', '  /compact  '),
      userRow('compact-with-args', '/compact 保留接口定义', { command: { name: 'compact' } })
    ]) {
      const messages = [
        userRow('u1', 'Hello'),
        {
          id: 'a1',
          role: 'assistant' as const,
          blocks: [{ type: 'text' as const, text: 'Hi there!' }],
          timestamp: 1500,
          source: 'transcript' as const
        },
        compactUser,
        compactionDivider('c1')
      ]
      const { slots } = buildNativeChatTranscript({
        messages,
        turnKeys: ['u1', 'u1', compactUser.id, compactUser.id],
        liveTurnKey: undefined,
        receipts: new Map(),
        turnStatuses: {
          active: null,
          completedByTurn: {
            u1: { thinking: false, startedAt: 1000, workedSeconds: 4, verdict: 'success' },
            [compactUser.id]: {
              thinking: false,
              startedAt: 1800,
              workedSeconds: 38,
              verdict: 'success'
            }
          }
        },
        turnDiffs: new Map(),
        expandedTurnKeys: new Set(),
        isWorking: false,
        lifecycleWorking: false
      })

      const { container, unmount } = render(
        <TooltipProvider>
          <NativeChatAgentContext value="antigravity">
            <div>
              {slots.map((slot) => (
                <NativeChatTranscriptRow
                  key={nativeChatSlotKey(slot)}
                  slot={slot}
                  context={rowContext()}
                />
              ))}
            </div>
          </NativeChatAgentContext>
        </TooltipProvider>
      )

      const text = container.textContent ?? ''
      expect(text).toContain('Hello')
      expect(text).toContain('Hi there!')
      expect(text).toContain('Context compacted')
      expect(text).not.toContain('/compact')
      expect(text).not.toContain('38s')
      expect(container.querySelectorAll('[data-native-chat-turn-status="settled"]').length).toBe(1)
      unmount()
    }
  })

  it('shows compacting activity indicator while compaction is in progress without rendering /compact bubble', () => {
    const compactUser = userRow('compact-active', '/compact', { command: { name: 'compact' } })
    const { result } = renderHook(() =>
      useNativeChatTranscriptSlots({
        line: { tailRow: 'activity', thinking: false },
        messages: [compactUser],
        turnKeys: ['compact-active'],
        liveTurnKey: 'compact-active',
        receipts: new Map(),
        turnStatuses: {
          active: { thinking: false, startedAt: 1000, workedSeconds: null },
          completedByTurn: {}
        },
        turnDiffs: new Map(),
        expandedTurnKeys: new Set(),
        isWorking: true,
        lifecycleWorking: false
      })
    )

    expect(result.current.slots).toHaveLength(0)
    expect(result.current.liveLine?.activityText).toBe('Compacting the conversation')

    const { container } = render(
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine line={result.current.liveLine!} />
      </NativeChatAgentContext>
    )
    expect(container.querySelector('[data-thinking-orb-phase="compacting"]')).not.toBeNull()
  })

  it('preserves error card and failed status when compaction fails', () => {
    const compactUser = userRow('compact-fail', '/compact', { command: { name: 'compact' } })
    const errorRow: NativeChatMessage = {
      id: 'compact-err',
      role: 'system',
      blocks: [{ type: 'text', text: 'Compaction failed: rate limit exceeded', tone: 'error' }],
      timestamp: 2000,
      source: 'transcript'
    }
    const { slots } = buildNativeChatTranscript({
      messages: [compactUser, errorRow],
      turnKeys: ['compact-fail', 'compact-fail'],
      liveTurnKey: undefined,
      receipts: new Map(),
      turnStatuses: {
        active: null,
        completedByTurn: {
          'compact-fail': {
            thinking: false,
            startedAt: 1000,
            workedSeconds: 6,
            verdict: 'failure'
          }
        }
      },
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(),
      isWorking: false,
      lifecycleWorking: false
    })

    const { container } = render(
      <TooltipProvider>
        <NativeChatAgentContext value="codex">
          <div>
            {slots.map((slot) => (
              <NativeChatTranscriptRow
                key={nativeChatSlotKey(slot)}
                slot={slot}
                context={rowContext()}
              />
            ))}
          </div>
        </NativeChatAgentContext>
      </TooltipProvider>
    )

    const text = container.textContent ?? ''
    expect(text).not.toContain('/compact')
    expect(text).toContain('Failed after 6s')
    expect(text).toContain('rate-limited')
    expect(container.querySelector('[data-native-chat-turn-status="settled"]')).not.toBeNull()
  })

  it('keeps meaningful assistant prose and does not affect normal messages or other slash commands', () => {
    const messages: NativeChatMessage[] = [
      userRow('u-slash', '/help'),
      {
        id: 'a-slash',
        role: 'assistant',
        blocks: [{ type: 'text', text: 'Available commands listed.' }],
        timestamp: 1200,
        source: 'transcript'
      },
      userRow('compact-reply', '/compact', { command: { name: 'compact' } }),
      {
        id: 'a-compact',
        role: 'assistant',
        blocks: [{ type: 'text', text: 'Preserved all API schemas.' }],
        timestamp: 1800,
        source: 'transcript'
      },
      compactionDivider('c2')
    ]
    const { slots } = buildNativeChatTranscript({
      messages,
      turnKeys: ['u-slash', 'u-slash', 'compact-reply', 'compact-reply', 'compact-reply'],
      liveTurnKey: undefined,
      receipts: new Map(),
      turnStatuses: {
        active: null,
        completedByTurn: {
          'u-slash': { thinking: false, startedAt: 1000, workedSeconds: 2, verdict: 'success' },
          'compact-reply': {
            thinking: false,
            startedAt: 1500,
            workedSeconds: 9,
            verdict: 'success'
          }
        }
      },
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(),
      isWorking: false,
      lifecycleWorking: false
    })

    const { container } = render(
      <TooltipProvider>
        <NativeChatAgentContext value="codex">
          <div>
            {slots.map((slot) => (
              <NativeChatTranscriptRow
                key={nativeChatSlotKey(slot)}
                slot={slot}
                context={rowContext()}
              />
            ))}
          </div>
        </NativeChatAgentContext>
      </TooltipProvider>
    )

    const text = container.textContent ?? ''
    expect(text).toContain('/help')
    expect(text).toContain('Available commands listed.')
    expect(text).toContain('Preserved all API schemas.')
    expect(text).toContain('Context compacted')
    expect(text).not.toContain('/compact')
  })

  it('keeps the expandable turn bar when a collapsed compact turn contains ordinary system prose', () => {
    const compactUser = userRow('compact-sys', '/compact', { command: { name: 'compact' } })
    const systemNotice: NativeChatMessage = {
      id: 'sys-notice',
      role: 'system',
      blocks: [{ type: 'text', text: 'Important provider notice' }],
      timestamp: 1500,
      source: 'transcript'
    }
    const messages = [compactUser, systemNotice, compactionDivider('c-sys')]

    function Harness() {
      const [expanded, setExpanded] = useState(false)
      const expandedTurnKeys = expanded ? new Set(['compact-sys']) : new Set<string>()
      const { slots } = buildNativeChatTranscript({
        messages,
        turnKeys: ['compact-sys', 'compact-sys', 'compact-sys'],
        liveTurnKey: undefined,
        receipts: new Map(),
        turnStatuses: {
          active: null,
          completedByTurn: {
            'compact-sys': {
              thinking: false,
              startedAt: 1000,
              workedSeconds: 14,
              verdict: 'success'
            }
          }
        },
        turnDiffs: new Map(),
        expandedTurnKeys,
        isWorking: false,
        lifecycleWorking: false
      })
      return (
        <TooltipProvider>
          <NativeChatAgentContext value="antigravity">
            <div>
              {slots.map((slot) => (
                <NativeChatTranscriptRow
                  key={nativeChatSlotKey(slot)}
                  slot={slot}
                  context={rowContext({
                    expandedTurnIds: expandedTurnKeys,
                    onToggleExpandedTurn: () => setExpanded((prev) => !prev)
                  })}
                />
              ))}
            </div>
          </NativeChatAgentContext>
        </TooltipProvider>
      )
    }

    const { container } = render(<Harness />)
    expect(container.textContent).toContain('Context compacted')
    expect(container.textContent).not.toContain('Important provider notice')
    const toggle = container.querySelector('button[data-native-chat-turn-status="settled"]')
    expect(toggle).not.toBeNull()
    fireEvent.click(toggle!)
    expect(container.textContent).toContain('Important provider notice')
  })

  it('does not hide natural-language /compact questions or group-room owner posts', () => {
    const question = userRow('u-question', '/compact 是什么意思？请解释这个命令')
    const { result } = renderHook(() =>
      useNativeChatTranscriptSlots({
        line: { tailRow: 'activity', thinking: true },
        messages: [question],
        turnKeys: ['u-question'],
        liveTurnKey: 'u-question',
        receipts: new Map(),
        turnStatuses: {
          active: { thinking: true, startedAt: 1000, workedSeconds: null },
          completedByTurn: {}
        },
        turnDiffs: new Map(),
        expandedTurnKeys: new Set(),
        isWorking: true,
        lifecycleWorking: false
      })
    )
    expect(result.current.slots).toHaveLength(1)
    expect(result.current.liveLine?.activityText).toBeNull()

    const { container } = render(
      <TooltipProvider>
        <NativeChatAgentContext value="claude">
          <div>
            <MessageRow message={question} expandSignal={false} onScrollMessageToTop={() => {}} />
            <MessageRow
              message={userRow('group-bare', '/compact')}
              expandSignal={false}
              showCompactCommand
              onScrollMessageToTop={() => {}}
            />
          </div>
        </NativeChatAgentContext>
      </TooltipProvider>
    )
    expect(container.textContent).toContain('/compact 是什么意思？请解释这个命令')
    expect(container.textContent).toContain('/compact')
  })
})
