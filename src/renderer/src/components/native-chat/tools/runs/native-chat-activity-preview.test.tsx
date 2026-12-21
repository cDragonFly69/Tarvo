// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatTurnStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../../messages/disclosure/native-chat-disclosure-store'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatTurnActivityLine } from '../../messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatReasoningBody } from '../../messages/reasoning/NativeChatReasoningDisclosure'
import { buildNativeChatTranscriptSlots } from '../../conversation/slots/native-chat-transcript-slots'
import { nativeChatSlotKey } from '../../conversation/slots/native-chat-transcript-slot-selection'
import {
  NativeChatTranscriptRow,
  type NativeChatTranscriptRowContext
} from '../../messages/rows/NativeChatTranscriptRow'
import { NativeChatActivityPreview } from './NativeChatActivityPreview'
import { NativeChatToolRun, type NativeChatToolRunAsides } from './NativeChatToolRun'
import {
  nativeChatTranscriptHidesLiveLine,
  nativeChatTranscriptShowsLiveWorkRun
} from './native-chat-transcript-work-runs'

beforeAll(async () => {
  await setRendererUiLanguage('zh')
})

afterAll(async () => {
  await setRendererUiLanguage('en')
})

afterEach(cleanup)

const commands: NativeChatBlock[] = Array.from({ length: 4 }, (_, index) => ({
  type: 'tool-call' as const,
  callId: `cmd-${index}`,
  name: 'bash',
  state: 'completed' as const,
  input: { command: `echo command-${index}` },
  durationMs: 1200
})).flatMap((call) => [call, { type: 'tool-result' as const, output: `command-${call.callId}` }])

function Harness({
  blocks = commands,
  live,
  workedSeconds,
  startedAt,
  endedAt,
  disclosureId = 'preview-run',
  asides,
  agent = 'codex'
}: {
  blocks?: NativeChatBlock[]
  live: boolean
  workedSeconds?: number
  startedAt?: number
  endedAt?: number
  disclosureId?: string
  asides?: NativeChatToolRunAsides
  agent?: string
}): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <TooltipProvider>
      <NativeChatAgentContext value={agent}>
        <NativeChatDisclosureContext.Provider value={store}>
          <NativeChatToolRun
            blocks={blocks}
            asides={asides}
            expandSignal={false}
            activeTurnIsWorking={live}
            trailing={live}
            disclosureId={disclosureId}
            turnStartedAt={startedAt}
            turnWorkedSeconds={workedSeconds}
            turnEndedAt={endedAt}
          />
        </NativeChatDisclosureContext.Provider>
      </NativeChatAgentContext>
    </TooltipProvider>
  )
}

describe('non-Antigravity activity summary', () => {
  it('shows one shimmering summary header with the latest three preview rows while tools run', () => {
    const view = render(<Harness live startedAt={Date.now() - 12_000} />)
    const headers = view.container.querySelectorAll('[data-native-chat-tool-run-header]')
    expect(headers).toHaveLength(1)
    const header = headers[0] as HTMLButtonElement
    expect(header.dataset.nativeChatToolRunState).toBe('live')
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(header.textContent).toContain('正在运行 4 条命令')
    expect(header.textContent).not.toContain('处理中')
    expect(header.textContent).toMatch(/正在运行 4 条命令 · \d+s/)
    expect(header.querySelector('.live-activity-focus')).not.toBeNull()

    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview?.getAttribute('data-state')).toBe('open')
    const rows = view.container.querySelectorAll('[data-native-chat-activity-preview-row]')
    expect(rows).toHaveLength(3)
    const previewText = preview?.textContent ?? ''
    expect(previewText).toContain('command-1')
    expect(previewText).toContain('command-2')
    expect(previewText).toContain('command-3')
    expect(previewText).not.toContain('command-0')
  })

  it('folds thinking into the preview chronology when thoughts precede calls', () => {
    const asides: NativeChatToolRunAsides = {
      before: new Map(),
      after: [<NativeChatReasoningBody key="thought" markdown="先核对工作区改动，再运行检查。" />]
    }
    const view = render(<Harness live startedAt={Date.now() - 5_000} asides={asides} />)
    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview?.textContent).toContain('先核对工作区改动')
    expect(view.container.querySelectorAll('[data-native-chat-activity-preview-row]')).toHaveLength(
      3
    )
  })

  it('collapses the preview on completion, freezes the settled summary and stops the shimmer', async () => {
    const view = render(<Harness live startedAt={Date.now() - 12_000} />)
    expect(view.container.querySelector('[data-native-chat-activity-preview]')).not.toBeNull()

    view.rerender(<Harness live={false} workedSeconds={12} />)
    const header = view.container.querySelector<HTMLButtonElement>(
      '[data-native-chat-tool-run-header]'
    )!
    expect(header.dataset.nativeChatToolRunState).toBe('settled')
    expect(header.textContent).toBe('已用时 12s · 运行 4 条命令')
    expect(header.querySelector('.live-activity-focus')).toBeNull()
    expect(header.querySelector('.text-destructive')).toBeNull()
    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview?.getAttribute('data-state')).toBe('closed')
    expect(preview?.getAttribute('aria-hidden')).toBe('true')

    await waitFor(() => {
      expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    })
  })

  it('stops ticking after completion and avoids a bogus 0s duration', () => {
    vi.useFakeTimers()
    try {
      const startedAt = Date.now() - 12_000
      const view = render(<Harness live startedAt={startedAt} />)
      const headerText = (): string =>
        view.container.querySelector('[data-native-chat-tool-run-header]')?.textContent ?? ''
      const liveText = headerText()
      expect(liveText).toMatch(/正在运行 4 条命令 · \d+s/)
      act(() => {
        vi.advanceTimersByTime(3_000)
      })
      expect(headerText()).not.toBe(liveText)

      view.rerender(<Harness live={false} startedAt={startedAt} workedSeconds={14} />)
      expect(headerText()).toBe('已用时 14s · 运行 4 条命令')
      act(() => {
        vi.advanceTimersByTime(5_000)
      })
      expect(headerText()).toBe('已用时 14s · 运行 4 条命令')

      view.rerender(<Harness live={false} startedAt={startedAt} endedAt={startedAt + 9_000} />)
      expect(headerText()).toBe('已用时 9s · 运行 4 条命令')
      act(() => {
        vi.advanceTimersByTime(3_000)
      })
      expect(headerText()).toBe('已用时 9s · 运行 4 条命令')

      view.rerender(<Harness live={false} startedAt={startedAt} />)
      expect(headerText()).toMatch(/已用时 \d+s/)
      expect(headerText()).not.toContain('已用时 0s')
      const fallbackText = headerText()
      act(() => {
        vi.advanceTimersByTime(4_000)
      })
      expect(headerText()).toBe(fallbackText)
    } finally {
      vi.useRealTimers()
    }
  })

  it('removes the preview immediately when reduced motion is requested', () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false
    })) as typeof window.matchMedia
    try {
      const view = render(<Harness live startedAt={Date.now() - 12_000} />)
      expect(view.container.querySelector('[data-native-chat-activity-preview]')).not.toBeNull()
      view.rerender(<Harness live={false} workedSeconds={12} />)
      expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    } finally {
      window.matchMedia = original
    }
  })

  it('unmounts a closing preview immediately when reduced motion turns on', () => {
    vi.useFakeTimers()
    const original = window.matchMedia
    let reduced = false
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    window.matchMedia = ((query: string) => ({
      get matches() {
        return query.includes('prefers-reduced-motion') ? reduced : false
      },
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        if (query.includes('prefers-reduced-motion')) {
          listeners.add(listener)
        }
      },
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.delete(listener)
      },
      dispatchEvent: () => false
    })) as typeof window.matchMedia
    try {
      const entries = [{ kind: 'thought' as const, key: 'thought', text: '先检查。' }]
      const view = render(<NativeChatActivityPreview entries={entries} open />)
      expect(view.container.querySelector('[data-native-chat-activity-preview]')).not.toBeNull()
      view.rerender(<NativeChatActivityPreview entries={entries} open={false} />)
      expect(
        view.container
          .querySelector('[data-native-chat-activity-preview]')
          ?.getAttribute('data-state')
      ).toBe('closed')
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      act(() => {
        reduced = true
        for (const listener of listeners) {
          listener({ matches: true } as MediaQueryListEvent)
        }
      })
      expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
      window.matchMedia = original
    }
  })

  it('keeps details open when the reader expanded them during the live run', async () => {
    const view = render(<Harness live startedAt={Date.now() - 8_000} />)
    const header = view.container.querySelector(
      '[data-native-chat-tool-run-header]'
    ) as HTMLButtonElement
    fireEvent.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('.work-log-scroll-fade')).not.toBeNull()

    view.rerender(<Harness live={false} workedSeconds={8} />)
    const settledHeader = view.container.querySelector(
      '[data-native-chat-tool-run-header]'
    ) as HTMLButtonElement
    expect(settledHeader.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('.work-log-scroll-fade')).not.toBeNull()
    await waitFor(() => {
      expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    })
  })

  it('reopens the bounded fade-scrolled details when the settled summary is clicked', () => {
    const view = render(<Harness live={false} workedSeconds={9} />)
    const header = view.container.querySelector(
      '[data-native-chat-tool-run-header]'
    ) as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(view.container.querySelector('.work-log-scroll-fade')).toBeNull()

    fireEvent.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('true')
    const details = view.container.querySelector('.work-log-scroll-fade')
    expect(details).not.toBeNull()
    expect(details?.textContent).toContain('echo command-3')

    fireEvent.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('false')
  })
})

describe('DeepSeek live preview', () => {
  it('shows the three-row preview while tools run and collapses it on completion', async () => {
    const view = render(<Harness agent="dsh" live startedAt={Date.now() - 12_000} />)
    const header = view.container.querySelector('[data-native-chat-tool-run-header]')!
    expect(header.querySelector('[data-deepseek-activity]')).not.toBeNull()
    expect(header.querySelector('.live-activity-focus')).not.toBeNull()
    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview?.getAttribute('data-state')).toBe('open')
    expect(view.container.querySelectorAll('[data-native-chat-activity-preview-row]')).toHaveLength(
      3
    )
    expect(preview?.textContent).toContain('command-3')

    view.rerender(<Harness agent="dsh" live={false} workedSeconds={12} />)
    expect(
      view.container
        .querySelector('[data-native-chat-activity-preview]')
        ?.getAttribute('data-state')
    ).toBe('closed')
    await waitFor(() => {
      expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    })
  })

  it('aligns DeepSeek thought previews without the sparkle glyph', () => {
    const asides: NativeChatToolRunAsides = {
      before: new Map(),
      after: [<NativeChatReasoningBody key="thought" markdown="先核对工作区改动，再运行检查。" />]
    }
    const view = render(<Harness agent="dsh" live startedAt={Date.now() - 5_000} asides={asides} />)
    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview?.textContent).toContain('先核对工作区改动')
    expect(preview?.className).toContain('thought]]:ps-1')
    const thoughtRow = view.container.querySelector(
      '[data-native-chat-activity-preview-row=thought]'
    )
    expect(thoughtRow?.querySelector('svg')).toBeNull()
  })
})

describe('pure thinking summary', () => {
  it('renders a thinking summary with elapsed time and a live preview', () => {
    const view = render(
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine
          startedAt={Date.now() - 7_000}
          line={{
            thinking: true,
            stopping: false,
            activityText: null,
            reasoning: {
              message: {
                id: 'thought-live',
                role: 'reasoning',
                source: 'transcript',
                timestamp: 1,
                blocks: []
              },
              markdown: '先检查现有时间线组件。\n\n再合并重复的摘要行。'
            }
          }}
        />
      </NativeChatAgentContext>
    )
    const activity = view.container.querySelector('[data-native-chat-turn-activity]')!
    expect(activity.textContent).toContain('先检查现有时间线组件。')
    expect(activity.textContent).toMatch(/· \d+s/)
    expect(activity.querySelector('.live-activity-focus')).not.toBeNull()
    expect(activity.querySelector('.lucide-chevron-right')).not.toBeNull()
    const rows = view.container.querySelectorAll('[data-native-chat-activity-preview-row]')
    expect(Array.from(rows, (row) => row.textContent)).toEqual(['再合并重复的摘要行。'])
  })

  it('renders the DeepSeek thinking line with its live preview and neutral shimmer', () => {
    const view = render(
      <NativeChatAgentContext value="dsh">
        <NativeChatTurnActivityLine
          startedAt={Date.now() - 7_000}
          line={{
            thinking: true,
            stopping: false,
            activityText: null,
            reasoning: {
              message: {
                id: 'thought-dsh',
                role: 'reasoning',
                source: 'transcript',
                timestamp: 1,
                blocks: []
              },
              markdown: '先检查现有时间线组件。\n\n再合并重复的摘要行。'
            }
          }}
        />
      </NativeChatAgentContext>
    )
    const activity = view.container.querySelector('[data-native-chat-turn-activity]')!
    expect(activity.querySelector('[data-deepseek-activity]')).not.toBeNull()
    expect(activity.querySelector('.live-activity-focus')).not.toBeNull()
    expect(activity.querySelector('.text-chat-file-link')).toBeNull()
    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview?.getAttribute('data-state')).toBe('open')
    expect(preview?.className).toContain('ps-6')
    const rows = view.container.querySelectorAll('[data-native-chat-activity-preview-row]')
    expect(Array.from(rows, (row) => row.textContent)).toEqual([
      '先检查现有时间线组件。',
      '再合并重复的摘要行。'
    ])
    for (const row of rows) {
      expect(row.querySelector('svg')).toBeNull()
    }
  })

  it('falls back to the compact thinking label without a reasoning summary', () => {
    const view = render(
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine
          startedAt={Date.now() - 3_000}
          line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    const activity = view.container.querySelector('[data-native-chat-turn-activity]')!
    expect(activity.textContent).toContain('思考中')
    expect(activity.textContent).not.toContain('…')
    expect(activity.textContent).toMatch(/· \d+s/)
    expect(activity.querySelector('.lucide-chevron-right')).toBeNull()
    expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
  })
})

describe('transcript duplication and Antigravity classic', () => {
  const startedAt = Date.now() - 20_000
  const turnStatuses = {
    active: { startedAt, thinking: false, workedSeconds: null },
    completedByTurn: {}
  }
  const messages: NativeChatMessage[] = [
    {
      id: 'request',
      role: 'user',
      source: 'transcript',
      timestamp: startedAt,
      blocks: [{ type: 'text', text: '检查项目状态' }]
    },
    {
      id: 'work',
      role: 'assistant',
      source: 'transcript',
      timestamp: startedAt + 1000,
      blocks: [
        {
          type: 'tool-call',
          callId: 'read',
          name: 'Read',
          state: 'completed',
          input: { file_path: 'src/app.ts' }
        },
        { type: 'tool-result', callId: 'read', output: 'ok' },
        {
          type: 'tool-call',
          callId: 'run',
          name: 'bash',
          state: 'running',
          input: { command: 'pnpm test' }
        }
      ]
    }
  ]

  function slotsFor() {
    return buildNativeChatTranscriptSlots({
      messages,
      turnKeys: ['request', 'request'],
      liveTurnKey: 'request',
      receipts: new Map(),
      turnStatuses,
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(),
      isWorking: true,
      lifecycleWorking: true,
      foldSettledTurns: false
    })
  }

  function TranscriptRows({ agent }: { agent: string }): React.JSX.Element {
    const store = useNativeChatDisclosures()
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
    return (
      <TooltipProvider>
        <NativeChatAgentContext value={agent}>
          <NativeChatDisclosureContext.Provider value={store}>
            <div>
              {slotsFor().map((slot) => (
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
  }

  const settledMessages: NativeChatMessage[] = messages.map((message, index) =>
    index === 0
      ? message
      : {
          ...message,
          blocks: message.blocks.map((block) =>
            block.type === 'tool-call' ? { ...block, state: 'completed' as const } : block
          )
        }
  )

  function completedSlots(verdict?: NativeChatTurnStatus['verdict']) {
    const status: NativeChatTurnStatus = {
      startedAt,
      thinking: false,
      workedSeconds: 12,
      ...(verdict !== undefined ? { verdict } : {})
    }
    const statuses: {
      active: NativeChatTurnStatus | null
      completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
    } = {
      active: null,
      completedByTurn: { request: status }
    }
    return {
      statuses,
      slots: buildNativeChatTranscriptSlots({
        messages: settledMessages,
        turnKeys: ['request', 'request'],
        liveTurnKey: undefined,
        receipts: new Map(),
        turnStatuses: statuses,
        turnDiffs: new Map(),
        expandedTurnKeys: new Set(),
        isWorking: false,
        lifecycleWorking: false,
        foldSettledTurns: false
      })
    }
  }

  function SettledRows({
    slots,
    statuses
  }: {
    slots: ReturnType<typeof buildNativeChatTranscriptSlots>
    statuses: {
      active: NativeChatTurnStatus | null
      completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
    }
  }): React.JSX.Element {
    const store = useNativeChatDisclosures()
    const context: NativeChatTranscriptRowContext = {
      expandSignal: false,
      revealedDiff: null,
      taskListPredecessors: new Map(),
      expandedTurnIds: new Set(),
      turnStatuses: statuses,
      onToggleExpandedTurn: () => {},
      onScrollMessageToTop: () => {},
      readerAtEnd: () => true,
      onRevealDiff: () => {}
    }
    return (
      <TooltipProvider>
        <NativeChatAgentContext value="codex">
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
  }

  it('removes the duplicate turn bar and bottom live line for non-Antigravity', () => {
    const view = render(<TranscriptRows agent="codex" />)
    expect(view.container.querySelectorAll('[data-native-chat-tool-run-header]')).toHaveLength(1)
    expect(view.container.querySelector('[data-native-chat-turn-status]')).toBeNull()
    expect(view.container.querySelector('[data-native-chat-turn-activity]')).toBeNull()
    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview).not.toBeNull()
    expect(view.container.querySelectorAll('[data-native-chat-activity-preview-row]')).toHaveLength(
      2
    )
    const header = view.container.querySelector('[data-native-chat-tool-run-header]')!
    expect(header.textContent).toContain('正在')
    expect(header.textContent).toMatch(/· \d+s/)
    expect(header.textContent).not.toContain('处理中')
    expect(nativeChatTranscriptShowsLiveWorkRun(slotsFor(), false)).toBe(true)
  })

  it('keeps the Stopping notice while a live work run is on screen', () => {
    const slots = slotsFor()
    expect(
      nativeChatTranscriptHidesLiveLine({ stopping: true, reasoning: null }, slots, false)
    ).toBe(false)
    expect(
      nativeChatTranscriptHidesLiveLine({ stopping: false, reasoning: null }, slots, false)
    ).toBe(true)
    expect(
      nativeChatTranscriptHidesLiveLine(
        { stopping: false, reasoning: { message: messages[1]!, markdown: '检查中。' } },
        slots,
        false
      )
    ).toBe(false)
    const line = render(
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine
          line={{ thinking: false, stopping: true, activityText: null, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    expect(line.container.textContent).toContain('正在停止')
    expect(line.container.querySelector('.live-activity-focus')).toBeNull()
    expect(line.container.querySelector('.lucide-chevron-right')).toBeNull()
  })

  it('hides the status bar for a normally completed turn', () => {
    const normal = completedSlots('success')
    const view = render(<SettledRows slots={normal.slots} statuses={normal.statuses} />)
    expect(view.container.querySelector('[data-native-chat-turn-status]')).toBeNull()
    expect(view.container.querySelector('[data-native-chat-tool-run-header]')).not.toBeNull()
    expect(view.container.textContent).toContain('已用时 12s')
  })

  it.each([
    ['cancellation', '中断'],
    ['superseded', '中断'],
    ['failure', '失败']
  ] as const)('keeps the %s terminal status bar visible', (verdict, wording) => {
    const terminal = completedSlots(verdict)
    const view = render(<SettledRows slots={terminal.slots} statuses={terminal.statuses} />)
    const bar = view.container.querySelector('[data-native-chat-turn-status]')
    expect(bar).not.toBeNull()
    expect(bar?.textContent).toContain(wording)
  })

  it('restores classic Antigravity tool runs and the starry live line', () => {
    const view = render(<TranscriptRows agent="antigravity" />)
    const classic = view.container.querySelector('[data-antigravity-tool-run="true"]')
    expect(classic).not.toBeNull()
    expect(
      classic?.querySelector('[data-native-chat-tool-run-header]')?.getAttribute('aria-expanded')
    ).toBe('true')
    expect(view.container.querySelector('[data-work-log]')).toBeNull()
    expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    // Antigravity's single active line carries the running clock, not a second turn bar.
    expect(view.container.querySelector('[data-native-chat-turn-status]')).toBeNull()
    expect(view.container.querySelector('.live-activity-focus')).toBeNull()
    expect(nativeChatTranscriptShowsLiveWorkRun(slotsFor(), true)).toBe(false)
    expect(
      nativeChatTranscriptHidesLiveLine({ stopping: false, reasoning: null }, slotsFor(), true)
    ).toBe(false)
    const activity = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatTurnActivityLine
          line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    expect(activity.container.querySelector('.lucide-sparkles')).not.toBeNull()
    expect(activity.container.querySelector('[data-task-working-shimmer]')).not.toBeNull()
    expect(activity.container.querySelector('.live-activity-focus')).toBeNull()
  })
})
