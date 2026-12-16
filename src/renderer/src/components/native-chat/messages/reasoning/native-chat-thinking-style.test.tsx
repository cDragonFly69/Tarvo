// @vitest-environment happy-dom
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatMessageList } from '../../NativeChatMessageList'
import {
  NativeChatThinkingMotion,
  ThinkingVisibleContext,
  nextThinkingIndex
} from './NativeChatThinkingMotion'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from '../../tools/runs/NativeChatToolRun'
import { NativeChatReasoningRow } from './NativeChatReasoningRow'
import { NativeChatTurnActivityLine } from './NativeChatTurnActivityLine'
import {
  NativeChatThinkingStyleContext,
  resolveNativeChatThinkingStyle
} from './native-chat-thinking-style'

afterEach(cleanup)

describe('native chat thinking style', () => {
  it.each([
    [{ agent: 'antigravity', model: 'claude-opus' }, 'gemini'],
    [{ agent: 'gemini', provider: 'openai' }, 'gemini'],
    [{ provider: 'Antigravity' }, 'gemini'],
    [{ model: 'google/gemini-3-pro' }, 'gemini'],
    [{ agent: 'claude' }, 'claude'],
    [{ provider: 'Anthropic', model: 'custom' }, 'claude'],
    [{ agent: 'codex', model: 'claude-sonnet' }, 'claude'],
    [{ agent: 'codex' }, 'gpt'],
    [{ model: ' GPT-5.4 ' }, 'gpt'],
    [{ provider: 'OpenAI' }, 'gpt'],
    [{ provider: 'xAI' }, 'grok'],
    [{ model: 'x-ai/grok-4' }, 'grok'],
    [{ agent: 'dsh' }, 'deepseek'],
    [{ agent: 'claude', provider: 'DeepSeek' }, 'deepseek'],
    [{ agent: 'claude', provider: 'Anthropic', model: 'deepseek-flash' }, 'deepseek'],
    [{ agent: 'codex', model: 'qwen3' }, 'default'],
    [{ agent: 'custom', provider: 'gateway', model: 'unknown-model' }, 'default'],
    [{}, 'default']
  ] as const)('resolves %o to %s', (source, style) => {
    expect(resolveNativeChatThinkingStyle(source)).toBe(style)
  })
})

const calls: NativeChatBlock[] = [
  { type: 'tool-call', name: 'Read', state: 'completed', input: { file_path: 'src/index.ts' } },
  { type: 'tool-result', output: 'ok' }
]

describe('native chat thinking presentation', () => {
  it.each([
    ['antigravity', 'claude-opus'],
    ['gemini', 'gemini-pro']
  ] as const)(
    'restores the classic non-timeline style and text-sm sizing for %s / %s',
    (agent, model) => {
      const view = (live: boolean) => (
        <NativeChatAgentContext value={agent}>
          <NativeChatThinkingStyleContext value={resolveNativeChatThinkingStyle({ agent, model })}>
            <NativeChatToolRun
              blocks={calls}
              activeTurnIsWorking={live}
              trailing={live}
              expandSignal={false}
            />
          </NativeChatThinkingStyleContext>
        </NativeChatAgentContext>
      )
      const { container, rerender } = render(view(true))
      const titleEl = () => container.querySelector('[data-native-chat-tool-run-title]')
      expect(
        container
          .querySelector('[data-native-chat-thinking]')
          ?.getAttribute('data-native-chat-thinking')
      ).toBe('gemini')
      expect(titleEl()?.textContent).not.toBe('Thinking and executing')
      expect(titleEl()?.className).toContain('text-sm')
      expect(container.querySelector('.native-chat-tool-run-timeline')).toBeNull()
      expect(container.querySelector('.native-chat-tool-run-timeline-row')).toBeNull()
      expect(container.querySelector('[data-native-chat-tool-run-chips]')).toBeNull()
      expect(container.querySelector('[data-native-chat-tool-run-steps]')).toBeNull()
      expect(container.querySelector('canvas[data-thinking-motion]')).toBeNull()
      expect(titleEl()?.className).toContain('animate-pulse')
      rerender(view(false))
      expect(titleEl()?.textContent).not.toBe('Finished thinking and executing')
      expect(container.querySelector('.lucide-check')).not.toBeNull()
      expect(titleEl()?.className).not.toContain('animate-pulse')
    }
  )

  it('keeps classic Gemini activity motion and canvas motion for ChatGPT, Grok and Claude', () => {
    const view = (agent: string) => (
      <NativeChatAgentContext value={agent}>
        <NativeChatTurnActivityLine
          line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    const gemini = render(view('gemini'))
    expect(gemini.container.querySelector('canvas[data-thinking-motion]')).toBeNull()
    expect(gemini.container.querySelector('.lucide-sparkles')).not.toBeNull()
    expect(gemini.container.querySelector('[data-task-working-shimmer]')).not.toBeNull()
    expect(
      gemini.container
        .querySelector('[data-native-chat-thinking]')
        ?.getAttribute('data-native-chat-thinking')
    ).toBe('gemini')
    gemini.unmount()

    for (const [agent, style] of [
      ['codex', 'gpt'],
      ['grok', 'grok'],
      ['claude', 'claude']
    ] as const) {
      const rendered = render(view(agent))
      expect(
        rendered.container.querySelector(`canvas[data-thinking-motion="${style}"]`)
      ).not.toBeNull()
      expect(rendered.container.querySelector('.lucide-sparkles')).toBeNull()
      expect(rendered.container.querySelector('[data-task-working-shimmer]')).toBeNull()
      rendered.unmount()
    }
  })

  it('keeps Gemini reasoning rows on the classic sparkle instead of a canvas', () => {
    const row = (agent: string) => (
      <NativeChatAgentContext value={agent}>
        <NativeChatReasoningRow
          message={{
            id: 'r',
            role: 'reasoning',
            timestamp: 0,
            provider: agent === 'gemini' ? 'google' : 'anthropic',
            state: 'running'
          }}
          turnIsWorking
          markdown="Summary"
        />
      </NativeChatAgentContext>
    )
    const gemini = render(row('gemini'))
    expect(gemini.container.querySelector('canvas[data-thinking-motion]')).toBeNull()
    expect(gemini.container.querySelector('svg')).not.toBeNull()
    expect(gemini.container.querySelector('[data-native-chat-thinking="gemini"]')).not.toBeNull()
    gemini.unmount()

    const claude = render(row('claude'))
    expect(claude.container.querySelector('canvas[data-thinking-motion="claude"]')).not.toBeNull()
    claude.unmount()
  })

  it.each([
    ['claude', 'sonnet', 'claude', 'Thinking', 'Thought'],
    ['codex', 'gpt-5', 'gpt', 'Working', 'Worked'],
    ['claude', 'deepseek-flash', 'deepseek', 'Reasoning', 'Reasoned'],
    ['other', 'custom', 'default', 'Thinking and executing', 'Finished thinking and executing']
  ] as const)(
    'keeps the %s / %s timeline with readable text-sm and stops motion on completion',
    (agent, model, style, active, settled) => {
      const view = (live: boolean) => (
        <NativeChatAgentContext value={agent}>
          <NativeChatThinkingStyleContext value={resolveNativeChatThinkingStyle({ agent, model })}>
            <NativeChatToolRun
              blocks={calls}
              activeTurnIsWorking={live}
              trailing={live}
              expandSignal={false}
            />
          </NativeChatThinkingStyleContext>
        </NativeChatAgentContext>
      )
      const { container, rerender } = render(view(true))
      const titleEl = () => container.querySelector('[data-native-chat-tool-run-title]')
      expect(titleEl()?.textContent).toBe(active)
      expect(titleEl()?.className).toContain('text-sm')
      expect(
        container
          .querySelector('[data-native-chat-thinking]')
          ?.getAttribute('data-native-chat-thinking')
      ).toBe(style)
      expect(container.querySelector(`canvas[data-thinking-motion="${style}"]`)).not.toBeNull()
      expect(container.querySelector('.native-chat-tool-run-timeline')).not.toBeNull()
      expect(container.querySelector('.native-chat-tool-run-timeline-row')).not.toBeNull()
      expect(container.querySelector('[data-native-chat-tool-run-chip="read"]')?.textContent).toBe(
        '1'
      )
      rerender(view(false))
      expect(titleEl()?.textContent).toBe(settled)
      expect(container.querySelector('canvas[data-thinking-motion]')).toBeNull()
    }
  )

  it('uses the reported model for elapsed reasoning, except in Antigravity', () => {
    const row = (agent: string) => (
      <NativeChatAgentContext value={agent}>
        <NativeChatReasoningRow
          message={{
            id: 'r',
            role: 'reasoning',
            timestamp: 0,
            state: 'completed',
            completedAt: 3000,
            model: 'deepseek-flash'
          }}
          markdown="Summary"
        />
      </NativeChatAgentContext>
    )
    const { getByText, rerender } = render(row('claude'))
    expect(getByText('Reasoned for 3s')).toBeDefined()
    rerender(row('antigravity'))
    expect(getByText('Thought for 3s')).toBeDefined()
  })

  it('keeps a routed model for provider-only rows and follows session changes', () => {
    const row = (model: string) => (
      <NativeChatAgentContext value="claude">
        <NativeChatThinkingStyleContext
          value={resolveNativeChatThinkingStyle({ agent: 'claude', model })}
        >
          <NativeChatReasoningRow
            message={{
              id: 'r',
              role: 'reasoning',
              timestamp: 0,
              provider: 'anthropic',
              state: 'running'
            }}
            turnIsWorking
            markdown="Summary"
          />
        </NativeChatThinkingStyleContext>
      </NativeChatAgentContext>
    )
    const { getByText, rerender } = render(row('deepseek-flash'))
    expect(getByText('Reasoning')).toBeDefined()
    rerender(row('claude-sonnet'))
    expect(getByText('Thinking')).toBeDefined()
  })

  it('keeps concrete activity and stop notices ahead of the running label', () => {
    const line = (activityText: string | null, stopping = false) => (
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine
          line={{ thinking: true, stopping, activityText, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    const { getByText, rerender } = render(line(null))
    expect(getByText('Working')).toBeDefined()
    rerender(line('Editing files'))
    expect(getByText('Editing files')).toBeDefined()
    rerender(line('Editing files', true))
    expect(getByText('Stopping…')).toBeDefined()
  })
})

it.each([false, true])('mounts the live transcript and settles with bot identity %s', (bot) => {
  const view = (working: boolean) => (
    <TooltipProvider>
      <NativeChatAgentContext value="codex">
        <NativeChatMessageList
          session={{
            messages: [
              {
                id: 'user',
                role: 'user',
                source: 'transcript',
                timestamp: 1,
                blocks: [{ type: 'text', text: 'Hi' }]
              }
            ],
            agent: 'codex',
            sessionId: 'motion',
            status: 'ready',
            readPhase: 'ready',
            hasMore: false,
            loadingEarlier: false,
            olderHistoryGeneration: 0,
            loadEarlier: async () => 'exhausted'
          }}
          isWorking={working}
          turnBot={bot ? { name: 'Bot', src: null, fallback: 'B' } : null}
          expandSignal={false}
        />
      </NativeChatAgentContext>
    </TooltipProvider>
  )
  const { container, rerender } = render(view(true))
  expect(container.querySelector('[data-thinking-motion="gpt"]')).not.toBeNull()
  rerender(view(false))
  expect(container.querySelector('[data-thinking-motion]')).toBeNull()
})

it('rotates without repeating a label', () => {
  for (let i = 0; i < 4; i++) {
    const index = nextThinkingIndex(i, 4)
    expect(index).not.toBe(i)
    expect(index).toBeGreaterThanOrEqual(0)
    expect(index).toBeLessThan(4)
  }
})

it('cancels the shared frame on every visibility boundary', () => {
  let intersect: (value: boolean) => void = () => {}
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const pending = new Set<number>()
  let id = 0
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        intersect = (value) => callback([{ isIntersecting: value }])
      }
      observe(canvas: HTMLCanvasElement) {
        Object.defineProperty(canvas, 'getContext', {
          value: () => ({
            canvas,
            setTransform: vi.fn(),
            clearRect: vi.fn(),
            measureText: () => ({ width: 0 })
          }),
          configurable: true
        })
      }
      disconnect() {}
    }
  )
  vi.stubGlobal('requestAnimationFrame', () => {
    pending.add(++id)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (token: number) => pending.delete(token))
  vi.spyOn(window, 'matchMedia').mockReturnValue(motion)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(28)
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const reduced = vi.spyOn(motion, 'matches', 'get').mockReturnValue(false)
  try {
    const view = (visible: boolean) => (
      <ThinkingVisibleContext value={visible}>
        <NativeChatThinkingMotion style="gpt" label="Thinking" />
      </ThinkingVisibleContext>
    )
    const { rerender, unmount } = render(view(true))
    intersect(true)
    expect(pending.size).toBe(1)
    intersect(false)
    expect(pending.size).toBe(0)
    intersect(true)
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(pending.size).toBe(0)
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(pending.size).toBe(1)
    reduced.mockReturnValue(true)
    motion.dispatchEvent(new Event('change'))
    expect(pending.size).toBe(0)
    reduced.mockReturnValue(false)
    motion.dispatchEvent(new Event('change'))
    expect(pending.size).toBe(1)
    rerender(view(false))
    expect(pending.size).toBe(0)
    rerender(view(true))
    intersect(true)
    expect(pending.size).toBe(1)
    unmount()
    expect(pending.size).toBe(0)
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('uses the live SSE model until stopping, even under a different session provider', () => {
  const view = (stopping: boolean) => (
    <NativeChatAgentContext value="codex">
      <NativeChatTurnActivityLine
        line={{
          thinking: true,
          stopping,
          activityText: null,
          reasoning: stopping
            ? null
            : {
                message: {
                  id: 'stream',
                  role: 'reasoning',
                  source: 'transcript',
                  blocks: [],
                  state: 'running',
                  timestamp: 1,
                  model: 'grok-4'
                },
                markdown: 'A partial thought'
              }
        }}
      />
    </NativeChatAgentContext>
  )
  const { container, rerender } = render(view(false))
  expect(container.querySelector('[data-thinking-motion="grok"]')).not.toBeNull()
  rerender(view(true))
  expect(container.querySelector('[data-thinking-motion]')).toBeNull()
})
