// @vitest-environment happy-dom
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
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
})
