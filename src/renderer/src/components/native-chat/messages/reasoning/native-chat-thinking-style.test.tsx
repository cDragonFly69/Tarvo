// @vitest-environment happy-dom
import { MessageRow } from '../rows/NativeChatMessageRow'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatMessageList } from '../../NativeChatMessageList'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatTurnActivityLine } from './NativeChatTurnActivityLine'
import {
  resolveNativeChatLiveLinePhase,
  resolveNativeChatToolRunPhase
} from './native-chat-activity-phase'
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
  it('maps live turn activities and tool categories to distinct phases', () => {
    expect(resolveNativeChatLiveLinePhase({ source: 'status', key: 'thinking' })).toBe('reasoning')
    expect(resolveNativeChatLiveLinePhase({ source: 'status', key: 'working' })).toBe('working')
    expect(resolveNativeChatLiveLinePhase({ source: 'status', key: 'stopping' })).toBeNull()
    expect(resolveNativeChatLiveLinePhase({ source: 'activity', text: 'Searching the web' })).toBe(
      'searching'
    )
    expect(
      resolveNativeChatLiveLinePhase({ source: 'activity', text: 'Compacting the conversation' })
    ).toBe('compacting')
    expect(
      resolveNativeChatLiveLinePhase({
        source: 'activity',
        text: 'Coordinating with another agent'
      })
    ).toBe('background')
    expect(resolveNativeChatLiveLinePhase({ source: 'activity', text: 'Waiting for 10s' })).toBe(
      'waiting'
    )
    expect(
      resolveNativeChatLiveLinePhase(
        { source: 'activity', text: 'Inspecting auth flow' },
        { thinking: true }
      )
    ).toBe('reasoning')
    expect(
      resolveNativeChatToolRunPhase([
        {
          type: 'tool-call',
          callId: '1',
          name: 'Grep',
          state: 'running',
          input: { pattern: 'foo' }
        }
      ])
    ).toBe('searching')
    expect(
      resolveNativeChatToolRunPhase([
        {
          type: 'tool-call',
          callId: '2',
          name: 'bash',
          state: 'running',
          input: { command: 'tavro browser open https://example.com' }
        }
      ])
    ).toBe('using')
    expect(
      resolveNativeChatToolRunPhase([
        { type: 'tool-call', callId: '3', name: 'Task', state: 'running', input: {} }
      ])
    ).toBe('background')
    expect(
      resolveNativeChatToolRunPhase([
        { type: 'tool-call', callId: '4', name: 'bash', state: 'running', input: { command: 'ls' } }
      ])
    ).toBe('working')
    expect(resolveNativeChatToolRunPhase([])).toBe('reasoning')
  })
  it('switches Codex and Claude phase indicators across live stages', () => {
    const { container, rerender } = render(
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine
          line={{
            thinking: false,
            stopping: false,
            activityText: 'Searching the web',
            reasoning: null
          }}
        />
      </NativeChatAgentContext>
    )
    expect(container.querySelector('[data-thinking-orb-phase="searching"]')).not.toBeNull()
    rerender(
      <NativeChatAgentContext value="codex">
        <NativeChatTurnActivityLine
          line={{
            thinking: false,
            stopping: false,
            activityText: 'Compacting the conversation',
            reasoning: null
          }}
        />
      </NativeChatAgentContext>
    )
    expect(container.querySelector('[data-thinking-orb-phase="compacting"]')).not.toBeNull()
    rerender(
      <NativeChatAgentContext value="claude">
        <NativeChatTurnActivityLine
          line={{
            thinking: false,
            stopping: false,
            activityText: 'Waiting for 5s',
            reasoning: null
          }}
        />
      </NativeChatAgentContext>
    )
    expect(container.querySelector('[data-claude-loader-phase="waiting"]')).not.toBeNull()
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
