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
import { NativeChatTurnActivityLine } from './NativeChatTurnActivityLine'
import { resolveNativeChatThinkingStyle } from './native-chat-thinking-style'

afterEach(cleanup)

describe('native chat thinking style', () => {
  it.each([
    [{ agent: 'codex', model: 'claude-sonnet', provider: 'Anthropic' }, 'gpt'],
    [{ agent: 'claude', model: 'deepseek-flash', provider: 'DeepSeek' }, 'claude'],
    [{ provider: 'OpenAI', model: 'gpt-5' }, 'default'],
    [{ agent: 'dsh' }, 'deepseek']
  ] as const)('resolves %o to %s', (source, style) => {
    expect(resolveNativeChatThinkingStyle(source)).toBe(style)
  })
})

const calls: NativeChatBlock[] = [
  { type: 'tool-call', name: 'Read', state: 'completed', input: { file_path: 'src/index.ts' } },
  { type: 'tool-result', output: 'ok' }
]

describe('native chat thinking presentation', () => {
  it('retains classic tool disclosure for gemini while routing antigravity to its independent native timeline', () => {
    const view = (agent: string, live: boolean) => (
      <NativeChatAgentContext value={agent}>
        <NativeChatToolRun
          blocks={calls}
          activeTurnIsWorking={live}
          trailing={live}
          expandSignal={false}
        />
      </NativeChatAgentContext>
    )
    const { container, rerender } = render(view('gemini', true))
    const titleEl = () => container.querySelector('[data-native-chat-tool-run-title]')
    expect(
      container
        .querySelector('[data-native-chat-thinking]')
        ?.getAttribute('data-native-chat-thinking')
    ).toBe('gemini')
    expect(titleEl()?.textContent).not.toBe('Thinking and executing')
    expect(titleEl()?.className).toContain('text-sm')
    expect(container.querySelector('[data-native-timeline]')).toBeNull()
    rerender(view('gemini', false))
    expect(titleEl()?.textContent).not.toBe('Finished thinking and executing')
    expect(container.querySelector('.lucide-check')).not.toBeNull()

    rerender(view('antigravity', true))
    expect(container.querySelector('[data-native-timeline="antigravity"]')).not.toBeNull()
    rerender(view('antigravity', false))
    expect(container.querySelector('[data-antigravity-phase="completed"]')).not.toBeNull()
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
