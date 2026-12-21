// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { agentRuntimeId } from '../../../../../shared/native-chat/agent-runtime'
import type {
  NativeChatBlock,
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../../shared/native-chat/native-chat-types'
import {
  nativeChatLiveLine,
  type NativeChatLiveLine
} from '../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import type { NativeChatTurnStatus } from '../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { NativeChatWorkingStatus } from '../conversation/turns/NativeChatWorkingStatus'
import { buildNativeChatTranscriptSlots } from '../conversation/slots/native-chat-transcript-slots'
import { nativeChatSlotKey } from '../conversation/slots/native-chat-transcript-slot-selection'
import {
  NativeChatTranscriptRow,
  type NativeChatTranscriptRowContext
} from '../messages/rows/NativeChatTranscriptRow'
import { NativeChatMarkdown } from '../markdown/NativeChatMarkdown'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../messages/disclosure/native-chat-disclosure-store'
import { NativeChatReasoningRow } from '../messages/reasoning/NativeChatReasoningRow'
import { NativeChatTurnActivityLine } from '../messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatUserBubble } from '../messages/rows/NativeChatUserBubble'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatToolRun } from '../tools/runs/NativeChatToolRun'
import { NativeChatDiffCard } from '../tools/diffs/NativeChatDiffCard'
import { NativeChatSurface } from '../NativeChatSurface'
import type { NativeChatSurfaceState } from '../use-native-chat-surface'

afterEach(cleanup)

const ANTIGRAVITY_AGENTS = ['antigravity', 'antigravity-cli', 'agy'] as const

const readCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'read-1',
  name: 'read_file',
  input: {
    Path: 'src/renderer/src/components/native-chat/NativeChatSurface.tsx',
    StartLine: 1,
    EndLine: 67
  },
  state: 'completed',
  durationMs: 120
}

const readResult: NativeChatToolResultBlock = {
  type: 'tool-result',
  callId: 'read-1',
  output: 'export function NativeChatSurface() {}'
}

const commandCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'cmd-1',
  name: 'run_command',
  input: { CommandLine: 'pnpm exec oxlint src/renderer/src/components/native-chat/' },
  state: 'completed',
  exitCode: 0,
  durationMs: 1240
}

const commandResult: NativeChatToolResultBlock = {
  type: 'tool-result',
  callId: 'cmd-1',
  output: 'Found 0 warnings and 0 errors.'
}

const blocks: NativeChatBlock[] = [readCall, readResult, commandCall, commandResult]

function DisclosureProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <TooltipProvider>
      <NativeChatDisclosureContext.Provider value={store}>
        {children}
      </NativeChatDisclosureContext.Provider>
    </TooltipProvider>
  )
}

describe('Antigravity phase-1 UI and antigravity-cli mapping', () => {
  it.each(ANTIGRAVITY_AGENTS)('maps %s to the antigravity runtime', (agent) => {
    expect(agentRuntimeId(agent)).toBe('antigravity')
  })

  it.each(ANTIGRAVITY_AGENTS)('normalizes the surface agent attribute for %s', (agent) => {
    const surface = {
      rootRef: { current: null },
      rootProps: {},
      appearance: { colorScheme: 'light' },
      find: { isOpen: false, query: '' },
      sessionHistory: 'conversation',
      menu: null,
      linkActionRequest: null,
      closeLinkActions: () => {},
      onLinkClick: () => {}
    } as unknown as NativeChatSurfaceState
    const view = render(
      <NativeChatSurface surface={surface} working={false} agent={agent}>
        <span>chat</span>
      </NativeChatSurface>
    )
    expect(
      view.container
        .querySelector('[data-native-chat-agent]')
        ?.getAttribute('data-native-chat-agent')
    ).toBe('antigravity')
  })

  it.each(ANTIGRAVITY_AGENTS)('renders the ice-blue bubble and classic tools for %s', (agent) => {
    const bubble = render(
      <NativeChatAgentContext value={agent}>
        <NativeChatUserBubble>hello</NativeChatUserBubble>
      </NativeChatAgentContext>
    )
    const card = bubble.container.querySelector('[data-antigravity-user-card="true"]')
    expect(card).not.toBeNull()
    expect(card?.className).toContain('max-w-[78%]')
    expect(card?.className).toContain('rounded-2xl')
    expect(card?.className).toContain('border-[var(--ag-user-border)]')
    expect(card?.className).toContain('bg-[var(--ag-user-surface)]')
    bubble.unmount()

    const run = render(
      <NativeChatAgentContext value={agent}>
        <DisclosureProvider>
          <NativeChatToolRun
            blocks={blocks}
            expandSignal={false}
            activeTurnIsWorking={false}
            trailing
            disclosureId={`classic:${agent}`}
          />
        </DisclosureProvider>
      </NativeChatAgentContext>
    )
    expect(run.container.querySelector('[data-work-log]')).toBeNull()
    expect(run.container.querySelector('[data-antigravity-tool-run="true"]')).not.toBeNull()
    expect(
      run.container
        .querySelector('[data-native-chat-tool-run-header]')
        ?.getAttribute('aria-expanded')
    ).toBe('true')
    const pill = run.container.querySelector('[data-antigravity-file-pill="true"]')
    expect(pill).not.toBeNull()
    expect(pill?.className).toContain('bg-transparent')
    expect(pill?.className).toContain('border-0')
    expect(pill?.className).toContain('text-[var(--ag-pill-foreground)]')
    expect(pill?.className).toContain('hover:bg-[var(--ag-pill-hover-surface)]')
    expect(pill?.className).toContain('hover:text-[var(--ag-pill-hover-foreground)]')
    expect(pill?.className).not.toContain('bg-chat-inline-code-surface')
    expect(pill?.className).not.toContain('border-chat-code-border')
    const commandCard = run.container.querySelector('[data-antigravity-command-card="true"]')
    expect(commandCard).not.toBeNull()
    expect(
      commandCard?.querySelector('[data-native-chat-tool-line]')?.getAttribute('aria-expanded')
    ).toBe('true')
    expect(commandCard?.textContent).toContain('exit 0')
    run.unmount()
  })

  it.each(ANTIGRAVITY_AGENTS)('renders verb-first markdown file pills for %s', (agent) => {
    const view = render(
      <NativeChatAgentContext value={agent}>
        <NativeChatMarkdown
          variant="document"
          content="Edited [NativeChatSurface.tsx](/repo/NativeChatSurface.tsx)."
        />
      </NativeChatAgentContext>
    )
    expect(view.container.querySelectorAll('[data-antigravity-file-pill="true"]')).toHaveLength(1)
    expect(view.container.querySelector('[data-native-chat-file-chip]')).toBeNull()
    const anchor = view.container.querySelector('a[data-native-chat-file-link]')
    expect(anchor).not.toBeNull()
    expect(anchor?.textContent).toContain('NativeChatSurface.tsx')
  })

  it.each(ANTIGRAVITY_AGENTS)(
    'uses the transparent hover-lit file pill in diff cards for %s',
    (agent) => {
      const view = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatDiffCard
            file={{
              path: 'src/renderer/src/tmp-dev-spec.md',
              oldPath: null,
              changeKind: 'edited',
              added: 34,
              removed: 0,
              lineNumbersKnown: true,
              truncated: false,
              lines: []
            }}
          />
        </NativeChatAgentContext>
      )
      const pill = view.container.querySelector('[data-antigravity-file-pill="true"]')
      expect(pill).not.toBeNull()
      expect(pill?.className).toContain('bg-transparent')
      expect(pill?.className).toContain('border-0')
      expect(pill?.className).toContain('font-mono')
      expect(pill?.className).toContain('hover:bg-[var(--ag-pill-hover-surface)]')
      expect(pill?.className).not.toContain('bg-chat-inline-code-surface')
      expect(pill?.className).not.toContain('border-chat-code-border')
      expect(pill?.textContent).toContain('tmp-dev-spec.md')
    }
  )

  it('keeps the Antigravity file pill tokens and markdown pill transparent until hover', () => {
    const css = readFileSync(join(import.meta.dirname, 'antigravity-chat-tokens.css'), 'utf8')
    expect(css).toContain('--ag-pill-foreground: #475569;')
    expect(css).toContain('--ag-pill-hover-foreground: #1e293b;')
    expect(css).toContain('--ag-pill-hover-surface: rgba(15, 23, 42, 0.05);')
    expect(css).toContain('--ag-pill-foreground: #cbd5e1;')
    expect(css).toContain('--ag-pill-hover-foreground: #f1f5f9;')
    expect(css).toContain('--ag-pill-hover-surface: rgba(255, 255, 255, 0.07);')
    expect(css).not.toContain('--ag-pill-surface')
    expect(css).not.toContain('--ag-pill-border')
    const markdownPill = css.match(/\[data-antigravity-file-pill\]\s*\{[^}]*\}/)?.[0] ?? ''
    expect(markdownPill).toContain('background: transparent;')
    expect(markdownPill).toContain('border: 0;')
    expect(markdownPill).toContain('color: var(--ag-pill-foreground);')
    expect(markdownPill).toContain('font-family: var(--chat-code-font-family, var(--font-mono));')
    expect(markdownPill).not.toContain('chat-inline-code-surface')
    expect(css).toMatch(
      /a:hover\s+\[data-antigravity-file-pill\][\s\S]*?background: var\(--ag-pill-hover-surface\)/
    )
    expect(css).toMatch(
      /\[data-antigravity-file-pill\]:hover\s*\{[^}]*color: var\(--ag-pill-hover-foreground\)/
    )
  })

  it.each(ANTIGRAVITY_AGENTS)(
    'renders the four-point thought block with duration and starry live line for %s',
    (agent) => {
      const thought = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatReasoningRow
            message={{
              id: 'ag-thought',
              role: 'reasoning',
              state: 'completed',
              timestamp: 1000,
              completedAt: 5000
            }}
            markdown="Checked the workspace before editing."
          />
        </NativeChatAgentContext>
      )
      expect(thought.container.querySelector('[data-native-chat-thinking="gemini"]')).not.toBeNull()
      expect(thought.container.textContent).toMatch(/4s/)
      expect(thought.container.textContent).not.toContain('Checked the workspace')
      thought.unmount()

      const activity = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatTurnActivityLine
            line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
          />
        </NativeChatAgentContext>
      )
      expect(activity.container.querySelector('.lucide-sparkles')).not.toBeNull()
      expect(activity.container.querySelector('[data-task-working-shimmer]')).not.toBeNull()
      expect(activity.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    }
  )
})

describe('Antigravity live activity preview and phase', () => {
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

  const waitingLine: NativeChatLiveLine = {
    thinking: false,
    stopping: false,
    activityText: null,
    reasoning: null
  }

  function AntigravityLine({
    line,
    startedAt
  }: {
    line: NativeChatLiveLine
    startedAt: number
  }): React.JSX.Element {
    return (
      <NativeChatAgentContext value="antigravity">
        <NativeChatTurnActivityLine line={line} startedAt={startedAt} />
      </NativeChatAgentContext>
    )
  }

  it('shows the latest three streaming thought lines and collapses when the phase ends', () => {
    vi.useFakeTimers()
    const now = 1_800_000_000_000
    vi.setSystemTime(now)
    const startedAt = now - 7_000
    const thinkingLine: NativeChatLiveLine = {
      thinking: true,
      stopping: false,
      activityText: null,
      reasoning: {
        message: {
          id: 'ag-live-thought',
          role: 'reasoning',
          source: 'transcript',
          timestamp: startedAt,
          blocks: []
        },
        markdown: '第一行思考\n第二行思考\n第三行思考\n第四行思考\n第五行思考'
      }
    }
    const view = render(<AntigravityLine line={thinkingLine} startedAt={startedAt} />)
    const activity = (): HTMLElement =>
      view.container.querySelector('[data-native-chat-turn-activity]')!
    expect(activity().textContent).toContain('正在思考')
    expect(activity().textContent).toContain('· 7s')
    expect(activity().textContent).not.toContain('处理中')
    const preview = (): Element | null =>
      view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview()?.getAttribute('data-state')).toBe('open')
    const rows = [...view.container.querySelectorAll('[data-native-chat-activity-preview-row]')]
    expect(rows.map((row) => row.textContent)).toEqual(['第三行思考', '第四行思考', '第五行思考'])
    expect(rows.every((row) => row.querySelector('svg') === null)).toBe(true)

    act(() => {
      vi.advanceTimersByTime(3_000)
    })
    expect(activity().textContent).toContain('· 10s')

    view.rerender(<AntigravityLine line={waitingLine} startedAt={startedAt} />)
    expect(preview()?.getAttribute('data-state')).toBe('closed')
    expect(activity().textContent).toContain('等待模型响应')
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(preview()).toBeNull()
  })

  it('shows the waiting phase with a ticking clock when no output has arrived', () => {
    vi.useFakeTimers()
    const now = 1_800_000_000_000
    vi.setSystemTime(now)
    const startedAt = now - 5_000
    const view = render(<AntigravityLine line={waitingLine} startedAt={startedAt} />)
    const text = (): string =>
      view.container.querySelector('[data-native-chat-turn-activity]')?.textContent ?? ''
    expect(text()).toContain('等待模型响应')
    expect(text()).toContain('· 5s')
    expect(text()).not.toContain('处理中')
    expect(view.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(text()).toContain('· 7s')
  })

  it('shows the running tool phase and the latest output lines while a tool is active', () => {
    vi.useFakeTimers()
    const now = 1_800_000_000_000
    vi.setSystemTime(now)
    const startedAt = now - 6_000
    const runningCall: NativeChatToolCallBlock = {
      type: 'tool-call',
      callId: 'ag-run',
      name: 'run_command',
      input: { CommandLine: 'pnpm test' },
      state: 'running'
    }
    const runningResult: NativeChatToolResultBlock = {
      type: 'tool-result',
      callId: 'ag-run',
      output: 'output-1\noutput-2\noutput-3\noutput-4'
    }
    const messages: NativeChatMessage[] = [
      {
        id: 'ag-tool-row',
        role: 'assistant',
        source: 'transcript',
        timestamp: startedAt,
        blocks: [runningCall, runningResult]
      }
    ]
    const line = nativeChatLiveLine({
      draws: true,
      thinking: false,
      messages,
      inLiveWorkingTurn: () => true
    })
    expect(line?.activeTool?.block).toBe(runningCall)
    const view = render(<AntigravityLine line={line!} startedAt={startedAt} />)
    const activity = (): HTMLElement =>
      view.container.querySelector('[data-native-chat-turn-activity]')!
    expect(activity().textContent).toContain('正在执行工具')
    expect(activity().textContent).toContain('· 6s')
    expect(activity().textContent).not.toContain('处理中')
    const preview = view.container.querySelector('[data-native-chat-activity-preview]')
    expect(preview?.getAttribute('data-state')).toBe('open')
    const rows = [...view.container.querySelectorAll('[data-native-chat-activity-preview-row]')]
    expect(rows).toHaveLength(3)
    expect(rows[0]?.textContent).toContain('正在运行')
    expect(rows[0]?.textContent).toContain('pnpm test')
    expect(rows[1]?.textContent).toBe('output-3')
    expect(rows[2]?.textContent).toBe('output-4')
    expect(preview?.textContent).not.toContain('output-1')
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(activity().textContent).toContain('· 8s')

    const settled = nativeChatLiveLine({
      draws: true,
      thinking: false,
      messages: [
        { ...messages[0]!, blocks: [{ ...runningCall, state: 'completed' }, runningResult] }
      ],
      inLiveWorkingTurn: () => true
    })
    expect(settled?.activeTool).toBeNull()
    view.rerender(<AntigravityLine line={settled!} startedAt={startedAt} />)
    expect(activity().textContent).toContain('等待模型响应')
    expect(
      view.container
        .querySelector('[data-native-chat-activity-preview]')
        ?.getAttribute('data-state')
    ).toBe('closed')
  })

  it('never stacks 已处理 with the live activity line while the turn runs, then shows the settled duration', () => {
    vi.useFakeTimers()
    const now = 1_800_000_000_000
    vi.setSystemTime(now)
    const startedAt = now - 18_000
    const bot = { name: '企鹅', src: null, fallback: 'Q', showName: true }
    const running = (
      <NativeChatAgentContext value="antigravity">
        <NativeChatWorkingStatus bot={bot} startedAt={startedAt} workedSeconds={null} />
        <NativeChatTurnActivityLine line={waitingLine} startedAt={startedAt} />
      </NativeChatAgentContext>
    )
    const view = render(running)
    const text = (): string => view.container.textContent ?? ''
    expect(text()).toContain('企鹅')
    expect(text()).not.toContain('已处理')
    expect(text()).not.toContain('处理中')
    expect(text()).toContain('等待模型响应')
    expect(text()).toContain('· 18s')
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(text()).toContain('· 20s')

    view.rerender(
      <NativeChatAgentContext value="antigravity">
        <NativeChatWorkingStatus bot={bot} startedAt={startedAt} workedSeconds={20} />
      </NativeChatAgentContext>
    )
    expect(text()).toContain('用时 20s')
    expect(text()).not.toContain('已处理')
  })

  it('hides the plain active turn bar while Antigravity runs and keeps the bot identity bar text-free', () => {
    vi.useFakeTimers()
    const now = 1_800_000_000_000
    vi.setSystemTime(now)
    const startedAt = now - 18_000
    const plain = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatWorkingStatus startedAt={startedAt} workedSeconds={null} />
      </NativeChatAgentContext>
    )
    expect(plain.container.querySelector('[data-native-chat-turn-status]')).toBeNull()
    expect(plain.container.textContent).not.toContain('已处理')
    plain.unmount()

    const identity = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatWorkingStatus
          bot={{ name: '企鹅', src: null, fallback: 'Q', showName: true }}
          startedAt={startedAt}
          workedSeconds={null}
        />
      </NativeChatAgentContext>
    )
    const bar = identity.container.querySelector('[data-native-chat-turn-status]')
    expect(bar?.textContent).toContain('企鹅')
    expect(bar?.textContent).not.toContain('已处理')
    expect(bar?.textContent).not.toContain('18s')
  })

  it('renders the Antigravity turn bar with bot identity only and one live clock while running', () => {
    vi.useFakeTimers()
    const now = 1_800_000_000_000
    vi.setSystemTime(now)
    const startedAt = now - 18_000
    const messages: NativeChatMessage[] = [
      {
        id: 'ag-request',
        role: 'user',
        source: 'transcript',
        timestamp: startedAt,
        blocks: [{ type: 'text', text: '检查项目状态' }]
      }
    ]
    const turnStatuses: {
      active: NativeChatTurnStatus | null
      completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
    } = {
      active: { startedAt, thinking: false, workedSeconds: null },
      completedByTurn: {}
    }
    const slots = buildNativeChatTranscriptSlots({
      messages,
      turnKeys: ['ag-request'],
      liveTurnKey: 'ag-request',
      receipts: new Map(),
      turnStatuses,
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(),
      isWorking: true,
      lifecycleWorking: true,
      foldSettledTurns: false
    })
    const context: NativeChatTranscriptRowContext = {
      turnBot: { name: '企鹅', src: null, fallback: 'Q', showName: true },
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
    function RunningTranscript(): React.JSX.Element {
      const store = useNativeChatDisclosures()
      return (
        <TooltipProvider>
          <NativeChatAgentContext value="antigravity">
            <NativeChatDisclosureContext.Provider value={store}>
              <div>
                {slots.map((slot) => (
                  <NativeChatTranscriptRow
                    key={nativeChatSlotKey(slot)}
                    slot={slot}
                    context={context}
                  />
                ))}
                <NativeChatTurnActivityLine line={waitingLine} context={context} />
              </div>
            </NativeChatDisclosureContext.Provider>
          </NativeChatAgentContext>
        </TooltipProvider>
      )
    }
    const view = render(<RunningTranscript />)
    const text = (): string => view.container.textContent ?? ''
    expect(text()).toContain('企鹅')
    expect(text()).not.toContain('已处理')
    expect(text()).not.toContain('处理中')
    expect(text()).toContain('等待模型响应')
    expect(text()).toContain('· 18s')
    const bar = view.container.querySelector('[data-native-chat-turn-status]')
    expect(bar?.textContent).toContain('企鹅')
    expect(bar?.textContent).not.toContain('18s')
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(text()).toContain('· 20s')
  })
})
