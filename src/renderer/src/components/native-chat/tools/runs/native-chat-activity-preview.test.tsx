// @vitest-environment happy-dom

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../shared/native-chat/native-chat-types'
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
import { NativeChatToolRun, type NativeChatToolRunAsides } from './NativeChatToolRun'
import { nativeChatTranscriptShowsLiveWorkRun } from './native-chat-transcript-work-runs'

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
  disclosureId = 'preview-run',
  asides
}: {
  blocks?: NativeChatBlock[]
  live: boolean
  workedSeconds?: number
  startedAt?: number
  disclosureId?: string
  asides?: NativeChatToolRunAsides
}): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <TooltipProvider>
      <NativeChatAgentContext value="codex">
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
    expect(view.container.querySelectorAll('[data-native-chat-activity-preview-row]')).toHaveLength(
      2
    )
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

  it('leaves the Antigravity classic starry path untouched', () => {
    const view = render(<TranscriptRows agent="antigravity" />)
    expect(view.container.querySelector('[data-antigravity-tool-run]')).not.toBeNull()
    expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    expect(view.container.querySelector('[data-native-chat-turn-status]')).not.toBeNull()
    expect(view.container.querySelector('.live-activity-focus')).toBeNull()
    expect(nativeChatTranscriptShowsLiveWorkRun(slotsFor(), true)).toBe(false)
    const activity = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatTurnActivityLine
          line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    expect(activity.container.querySelector('.lucide-sparkles')).not.toBeNull()
    expect(activity.container.querySelector('.live-activity-focus')).toBeNull()
  })
})
