// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentSessionLatestTurn } from '../../../../../../shared/agent-session/agent-session-wire'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatLiveSession } from '../../session/terminal/read/native-chat-live-session-contract'
import { useNativeChatTranscriptProjection } from './use-native-chat-transcript-projection'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const head: NativeChatMessage = {
  id: 'head',
  role: 'assistant',
  timestamp: 0,
  source: 'transcript',
  blocks: [{ type: 'text', text: 'start' }]
}

const toolMessage: NativeChatMessage = {
  id: 'tool-1',
  role: 'assistant',
  timestamp: 1,
  source: 'transcript',
  blocks: [{ type: 'tool-call', name: 'Read', input: {}, callId: 'c1', state: 'running' }]
}

const session = (overrides: Partial<NativeChatLiveSession>): NativeChatLiveSession => ({
  messages: [],
  status: 'ready',
  sessionId: 'session-1',
  agent: 'claude',
  hasMore: false,
  loadingEarlier: false,
  olderHistoryGeneration: 0,
  loadEarlier: () => new Promise<never>(() => undefined),
  readPhase: 'ready',
  ...overrides
})

type Args = {
  session: NativeChatLiveSession
  latestTurn?: AgentSessionLatestTurn | null
}

function renderProjection(initialProps: Args) {
  return renderHook(
    (input: Args) =>
      useNativeChatTranscriptProjection(input.session, undefined, undefined, input.latestTurn),
    { initialProps }
  )
}

it('flushes an interrupted transcript lifecycle immediately during the batch window', () => {
  vi.useFakeTimers()
  const initial = [head]
  const updated = [head, toolMessage]
  const hook = renderProjection({ session: session({ messages: initial }) })
  expect(hook.result.current.messages[0]?.blocks).toHaveLength(1)
  act(() => {
    hook.rerender({ session: session({ messages: updated }) })
  })
  expect(hook.result.current.messages[0]?.blocks).toHaveLength(1)
  act(() => {
    hook.rerender({
      session: session({
        messages: updated,
        transcriptLifecycle: { state: 'interrupted', turnId: 'turn-1', timestamp: 2 }
      })
    })
  })
  expect(hook.result.current.messages[0]?.blocks).toHaveLength(2)
  expect(vi.getTimerCount()).toBe(0)
  act(() => {
    vi.advanceTimersByTime(32)
  })
  expect(hook.result.current.messages[0]?.blocks).toHaveLength(2)
})

it('flushes an off-page interrupted latestTurn immediately during the batch window', () => {
  vi.useFakeTimers()
  const initial = [head]
  const updated = [head, toolMessage]
  const running = {
    itemId: 'turn-item',
    observedAt: 1,
    turn: { turnId: 'turn-1', state: 'running' as const }
  }
  const hook = renderProjection({
    session: session({ messages: initial }),
    latestTurn: running
  })
  expect(hook.result.current.messages[0]?.blocks).toHaveLength(1)
  act(() => {
    hook.rerender({ session: session({ messages: updated }), latestTurn: running })
  })
  expect(hook.result.current.messages[0]?.blocks).toHaveLength(1)
  const interrupted: AgentSessionLatestTurn = {
    ...running,
    turn: { ...running.turn, state: 'interrupted' }
  }
  act(() => {
    hook.rerender({ session: session({ messages: updated }), latestTurn: interrupted })
  })
  expect(hook.result.current.messages[0]?.blocks).toHaveLength(2)
  expect(vi.getTimerCount()).toBe(0)
})
