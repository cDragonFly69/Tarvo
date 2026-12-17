// @vitest-environment happy-dom
import { MessageRow } from '../rows/NativeChatMessageRow'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatMessageList } from '../../NativeChatMessageList'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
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

describe('activity', () => {
  it.each(['codex', 'claude', 'dsh', 'gemini', 'antigravity'])(
    'uses the right shimmer for %s',
    (agent) => {
      const { container } = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatTurnActivityLine
            line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
          />
        </NativeChatAgentContext>
      )
      expect(container.querySelector('canvas')).toBeNull()
      expect(
        container.querySelector(
          agent === 'antigravity' ? '.lucide-sparkles' : '.live-activity-focus'
        )
      ).not.toBeNull()
    }
  )
  it('keeps concrete activity and stop notices ahead of the running label', () => {
    const line = (activityText: string | null, stopping = false) => (
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine
          line={{ thinking: true, stopping, activityText, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    const { getAllByText, rerender } = render(line(null))
    expect(getAllByText('Thinking')).toBeDefined()
    rerender(line('Editing files'))
    expect(getAllByText('Editing files')).toBeDefined()
    rerender(line('Editing files', true))
    expect(getAllByText('Stopping…')).toBeDefined()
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
  expect(container.querySelector('.live-activity-focus')).not.toBeNull()
  rerender(view(false))
  expect(container.querySelector('.live-activity-focus')).toBeNull()
})
it('renders consecutive history thoughts under a single WorkLog disclosure', () => {
  const workRun = Array.from({ length: 15 }, (_, i) => ({
    id: String(i),
    role: 'reasoning' as const,
    source: 'transcript' as const,
    timestamp: 1000 + i * 1000,
    completedAt: 2000 + i * 1000,
    state: 'completed' as const,
    blocks: [{ type: 'text' as const, text: `Thought number ${i}` }]
  }))
  const { container } = render(
    <TooltipProvider>
      <NativeChatAgentContext value="codex">
        <MessageRow
          message={workRun[0]!}
          workRun={workRun}
          expandSignal={false}
          onScrollMessageToTop={() => {}}
        />
      </NativeChatAgentContext>
    </TooltipProvider>
  )
  const headers = container.querySelectorAll('[data-work-log] button')
  expect(headers).toHaveLength(1)
  expect(headers[0]?.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(headers[0]!)
  expect(container.textContent).toContain('Thought number 14')
})
