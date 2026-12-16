// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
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
      rerender(view(false))
      expect(titleEl()?.textContent).not.toBe('Finished thinking and executing')
      expect(container.querySelector('.lucide-check')).not.toBeNull()
    }
  )

  it.each([
    ['claude', 'sonnet', 'claude', 'Thinking', 'Thought', 'native-chat-thinking-pulse'],
    ['codex', 'gpt-5', 'gpt', 'Working', 'Worked', 'native-chat-tool-run-sparkle'],
    ['claude', 'deepseek-flash', 'deepseek', 'Reasoning', 'Reasoned', 'native-chat-thinking-pulse'],
    [
      'other',
      'custom',
      'default',
      'Thinking and executing',
      'Finished thinking and executing',
      'native-chat-thinking-pulse'
    ]
  ] as const)(
    'keeps the %s / %s timeline with readable text-sm and stops motion on completion',
    (agent, model, style, active, settled, motion) => {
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
      expect(container.querySelector(`svg.${motion}`)).not.toBeNull()
      expect(container.querySelector('.native-chat-tool-run-timeline')).not.toBeNull()
      expect(container.querySelector('.native-chat-tool-run-timeline-row')).not.toBeNull()
      expect(container.querySelector('[data-native-chat-tool-run-chip="read"]')?.textContent).toBe(
        '1'
      )
      rerender(view(false))
      expect(titleEl()?.textContent).toBe(settled)
      expect(
        container.querySelector(
          '.native-chat-thinking-pulse, .native-chat-tool-run-sparkle, .native-chat-tool-run-shimmer'
        )
      ).toBeNull()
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
