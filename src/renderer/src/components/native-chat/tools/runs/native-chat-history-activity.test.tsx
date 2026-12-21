// @vitest-environment happy-dom

import { act, cleanup, render } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatTurnStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { buildNativeChatTranscriptSlots } from '../../conversation/slots/native-chat-transcript-slots'
import { nativeChatSlotKey } from '../../conversation/slots/native-chat-transcript-slot-selection'
import { NativeChatDisclosureContext } from '../../messages/disclosure/native-chat-disclosure-store'
import { NativeChatReasoningBody } from '../../messages/reasoning/NativeChatReasoningDisclosure'
import {
  NativeChatTranscriptRow,
  type NativeChatTranscriptRowContext
} from '../../messages/rows/NativeChatTranscriptRow'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun, type NativeChatToolRunAsides } from './NativeChatToolRun'

beforeAll(async () => {
  await setRendererUiLanguage('zh')
})

afterAll(async () => {
  await setRendererUiLanguage('en')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const DISCLOSURE_STORE = {
  read: () => undefined,
  write: () => {},
  toolRunMeasurements: new Map()
}

const RUNNING_ICON_SELECTORS = [
  '[data-thinking-orbit]',
  '[data-thinking-orb]',
  '[data-thinking-still]',
  '[data-deepseek-activity]'
]

function settledDurationText(agent: string, duration: string): string {
  const seconds = duration.replace(/s$/u, '')
  return agent === 'dsh' ? `已完成，用时 ${seconds} 秒` : `已用时 ${seconds}s`
}

function liveDurationText(agent: string, seconds: number): string {
  return agent === 'dsh' ? `${seconds} 秒` : `${seconds}s`
}

function historyBlocks(id: string, name: 'bash' | 'Read', running = false): NativeChatBlock[] {
  const input = name === 'bash' ? { command: `echo ${id}` } : { file_path: `src/${id}.ts` }
  return [
    {
      type: 'tool-call',
      callId: id,
      name,
      input,
      state: running ? 'running' : 'completed'
    },
    ...(running ? [] : [{ type: 'tool-result' as const, callId: id, output: 'ok' }])
  ]
}

function alternatingMessages(now: number): NativeChatMessage[] {
  return [
    {
      id: 'request',
      role: 'user',
      source: 'transcript',
      timestamp: now - 14_000,
      blocks: [{ type: 'text', text: 'check the project' }]
    },
    {
      id: 'seg-1',
      role: 'assistant',
      source: 'transcript',
      timestamp: now - 13_000,
      completedAt: now - 11_000,
      blocks: [{ type: 'text', text: 'first segment' }, ...historyBlocks('a', 'Read')]
    },
    {
      id: 'seg-2',
      role: 'assistant',
      source: 'transcript',
      timestamp: now - 10_000,
      completedAt: now - 7_000,
      blocks: [{ type: 'text', text: 'second segment' }, ...historyBlocks('b', 'bash')]
    },
    {
      id: 'seg-3',
      role: 'assistant',
      source: 'transcript',
      timestamp: now - 6_000,
      completedAt: now - 2_000,
      blocks: [{ type: 'text', text: 'third segment' }, ...historyBlocks('c', 'Read')]
    },
    {
      id: 'seg-live',
      role: 'assistant',
      source: 'transcript',
      timestamp: null,
      blocks: [{ type: 'text', text: 'next step' }, ...historyBlocks('d', 'bash', true)]
    }
  ]
}

describe('alternating history activity segments', () => {
  it.each(['claude', 'codex', 'dsh'] as const)(
    'keeps past segments settled with their own durations and only the live tail running (%s)',
    (agent) => {
      vi.useFakeTimers()
      const now = 1_800_000_000_000
      vi.setSystemTime(now)
      const messages = alternatingMessages(now)
      const turnStatuses: {
        active: NativeChatTurnStatus | null
        completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
      } = {
        active: { startedAt: now - 14_000, thinking: false, workedSeconds: null },
        completedByTurn: {}
      }
      const slots = buildNativeChatTranscriptSlots({
        messages,
        turnKeys: messages.map(() => 'request'),
        liveTurnKey: 'request',
        receipts: new Map(),
        turnStatuses,
        turnDiffs: new Map(),
        expandedTurnKeys: new Set(),
        isWorking: true,
        lifecycleWorking: true,
        foldSettledTurns: false
      })
      const store = DISCLOSURE_STORE
      const context: NativeChatTranscriptRowContext = {
        expandSignal: false,
        revealedDiff: null,
        taskListPredecessors: new Map(),
        expandedTurnIds: new Set(),
        turnStatuses,
        onToggleExpandedTurn: () => {},
        onScrollMessageToTop: () => {},
        readerAtEnd: () => true,
        onRevealDiff: () => {}
      }
      const transcript = (
        <TooltipProvider>
          <NativeChatAgentContext value={agent}>
            <NativeChatDisclosureContext.Provider value={store}>
              <div>
                {slots.map((slot) => (
                  <NativeChatTranscriptRow
                    key={nativeChatSlotKey(slot)}
                    slot={slot}
                    context={context}
                  />
                ))}
              </div>
            </NativeChatDisclosureContext.Provider>
          </NativeChatAgentContext>
        </TooltipProvider>
      )
      const view = render(transcript)
      const headers = (): string[] =>
        [...view.container.querySelectorAll('[data-native-chat-tool-run-wrap]')].map(
          (row) => row.querySelector('[data-native-chat-tool-run-header]')?.textContent ?? ''
        )
      const rows = [...view.container.querySelectorAll('[data-native-chat-tool-run-wrap]')]
      expect(rows).toHaveLength(4)
      const expected = ['2s', '3s', '4s']
      for (const [index, duration] of expected.entries()) {
        const row = rows[index]!
        const header = row.querySelector('[data-native-chat-tool-run-header]')!
        expect(header.getAttribute('data-native-chat-tool-run-state')).toBe('settled')
        expect(header.textContent).toContain(settledDurationText(agent, duration))
        expect(header.textContent).not.toContain(settledDurationText(agent, '14'))
        expect(row.querySelector('.live-activity-focus')).toBeNull()
        for (const selector of RUNNING_ICON_SELECTORS) {
          expect(row.querySelector(selector)).toBeNull()
        }
      }
      const liveRow = rows[3]!
      const liveHeader = liveRow.querySelector('[data-native-chat-tool-run-header]')!
      expect(liveHeader.getAttribute('data-native-chat-tool-run-state')).toBe('live')
      expect(liveHeader.textContent).toContain('正在运行')
      expect(liveHeader.textContent).toContain(liveDurationText(agent, 14))
      expect(liveRow.querySelector('.live-activity-focus')).not.toBeNull()
      if (agent === 'claude') {
        expect(liveRow.querySelector('[data-thinking-orbit]')).not.toBeNull()
      } else if (agent === 'codex') {
        expect(liveRow.querySelector('[data-thinking-orb]')).not.toBeNull()
      } else {
        expect(liveRow.querySelector('[data-deepseek-activity]')).not.toBeNull()
      }

      const before = headers()
      act(() => {
        vi.advanceTimersByTime(5_000)
      })
      const after = headers()
      expect(after.slice(0, 3)).toEqual(before.slice(0, 3))
      expect(after[0]).toContain(settledDurationText(agent, '2'))
      expect(after[1]).toContain(settledDurationText(agent, '3'))
      expect(after[2]).toContain(settledDurationText(agent, '4'))
      expect(after[3]).toContain(liveDurationText(agent, 19))
    }
  )

  it.each(['claude', 'codex', 'dsh'] as const)(
    'clears the history thinking icon and ignores stale running calls (%s)',
    (agent) => {
      vi.useFakeTimers()
      const now = 1_800_000_000_000
      vi.setSystemTime(now)
      const asides: NativeChatToolRunAsides = {
        before: new Map(),
        after: [<NativeChatReasoningBody key="thought" markdown="Checked the previous step." />]
      }
      const store = DISCLOSURE_STORE
      const view = render(
        <TooltipProvider>
          <NativeChatAgentContext value={agent}>
            <NativeChatDisclosureContext.Provider value={store}>
              <NativeChatToolRun
                blocks={historyBlocks('hist-done', 'bash')}
                asides={asides}
                expandSignal={false}
                activeTurnIsWorking
                trailing={false}
                disclosureId="hist-done"
                segmentStartedAt={now - 5_000}
                segmentCompletedAt={now - 2_000}
              />
              <NativeChatToolRun
                blocks={historyBlocks('hist-stale', 'Read', true)}
                asides={asides}
                expandSignal={false}
                activeTurnIsWorking
                trailing={false}
                disclosureId="hist-stale"
                segmentStartedAt={now - 9_000}
                segmentCompletedAt={now - 4_000}
              />
              <NativeChatToolRun
                blocks={historyBlocks('live', 'bash', true)}
                asides={asides}
                expandSignal={false}
                activeTurnIsWorking
                trailing
                disclosureId="live"
                turnStartedAt={now - 14_000}
              />
            </NativeChatDisclosureContext.Provider>
          </NativeChatAgentContext>
        </TooltipProvider>
      )
      const rows = [...view.container.querySelectorAll('[data-native-chat-tool-run-wrap]')]
      expect(rows).toHaveLength(3)
      const expected = ['3s', '5s']
      for (const [index, duration] of expected.entries()) {
        const row = rows[index]!
        const header = row.querySelector('[data-native-chat-tool-run-header]')!
        expect(header.getAttribute('data-native-chat-tool-run-state')).toBe('settled')
        expect(header.textContent).toContain(settledDurationText(agent, duration))
        expect(header.textContent).not.toContain(settledDurationText(agent, '14'))
        expect(row.querySelector('.live-activity-focus')).toBeNull()
        for (const selector of RUNNING_ICON_SELECTORS) {
          expect(row.querySelector(selector)).toBeNull()
        }
      }
      const liveRow = rows[2]!
      const liveHeader = liveRow.querySelector('[data-native-chat-tool-run-header]')!
      expect(liveHeader.getAttribute('data-native-chat-tool-run-state')).toBe('live')
      expect(liveHeader.textContent).toContain(liveDurationText(agent, 14))
      expect(liveRow.querySelector('.live-activity-focus')).not.toBeNull()
      if (agent === 'claude') {
        expect(liveRow.querySelector('[data-thinking-orbit]')).not.toBeNull()
      } else if (agent === 'codex') {
        expect(liveRow.querySelector('[data-thinking-orb]')).not.toBeNull()
      } else {
        expect(liveRow.querySelector('[data-deepseek-activity]')).not.toBeNull()
      }

      const firstHeader = rows[0]!.querySelector('[data-native-chat-tool-run-header]')!
      const firstText = firstHeader.textContent
      act(() => {
        vi.advanceTimersByTime(5_000)
      })
      expect(firstHeader.textContent).toBe(firstText)
      expect(firstHeader.textContent).not.toContain('8s')
    }
  )

  it('keeps Antigravity classic history settled without live animations or elapsed duplication', () => {
    vi.useFakeTimers()
    const now = 1_800_000_000_000
    vi.setSystemTime(now)
    const messages = alternatingMessages(now)
    const turnStatuses: {
      active: NativeChatTurnStatus | null
      completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
    } = {
      active: { startedAt: now - 14_000, thinking: false, workedSeconds: null },
      completedByTurn: {}
    }
    const slots = buildNativeChatTranscriptSlots({
      messages,
      turnKeys: messages.map(() => 'request'),
      liveTurnKey: 'request',
      receipts: new Map(),
      turnStatuses,
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(),
      isWorking: true,
      lifecycleWorking: true,
      foldSettledTurns: true,
      groupThoughts: false
    })
    const store = DISCLOSURE_STORE
    const context: NativeChatTranscriptRowContext = {
      expandSignal: false,
      revealedDiff: null,
      taskListPredecessors: new Map(),
      expandedTurnIds: new Set(),
      turnStatuses,
      onToggleExpandedTurn: () => {},
      onScrollMessageToTop: () => {},
      readerAtEnd: () => true,
      onRevealDiff: () => {}
    }
    const view = render(
      <TooltipProvider>
        <NativeChatAgentContext value="antigravity-cli">
          <NativeChatDisclosureContext.Provider value={store}>
            <div>
              {slots.map((slot) => (
                <NativeChatTranscriptRow
                  key={nativeChatSlotKey(slot)}
                  slot={slot}
                  context={context}
                />
              ))}
            </div>
          </NativeChatDisclosureContext.Provider>
        </NativeChatAgentContext>
      </TooltipProvider>
    )
    const headers = [
      ...view.container.querySelectorAll(
        '[data-antigravity-tool-run="true"] [data-native-chat-tool-run-header]'
      )
    ]
    expect(headers.length).toBeGreaterThanOrEqual(4)
    const states = headers.map((header) => header.getAttribute('data-native-chat-tool-run-state'))
    expect(states.slice(0, 3)).toEqual(['settled', 'settled', 'settled'])
    expect(states.at(-1)).toBe('live')
    expect(view.container.querySelectorAll('.live-activity-focus')).toHaveLength(0)
    expect(view.container.textContent).not.toContain('已用时 14s')
    // The live line owns the running clock; the bar must not also show "已处理 14s".
    expect(view.container.querySelector('[data-native-chat-turn-status]')).toBeNull()
    expect(view.container.textContent).not.toContain('已处理 14s')
  })
})
