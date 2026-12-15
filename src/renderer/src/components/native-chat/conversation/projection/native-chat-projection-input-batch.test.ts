// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentJournalRenderItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import {
  useNativeChatBatchedProjectionInput,
  type UseNativeChatBatchedProjectionInputArgs
} from './native-chat-projection-input-batch'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const message = (id: string, extra: Partial<NativeChatMessage> = {}): NativeChatMessage => ({
  id,
  role: 'assistant',
  timestamp: 1,
  source: 'transcript',
  blocks: [{ type: 'text', text: id }],
  ...extra
})

const toolRunning = (id: string): NativeChatMessage =>
  message(id, {
    blocks: [{ type: 'tool-call', name: 'Read', input: {}, callId: id, state: 'running' }]
  })

const journal = (itemId: string, body: AgentJournalRenderItem['body']): AgentJournalRenderItem => ({
  itemId,
  revision: 1,
  sequence: Number(itemId.replace(/\D/g, '') || 0) + 1,
  observedAt: 1,
  body
})

const props = (
  messages: NativeChatMessage[],
  overrides: Partial<UseNativeChatBatchedProjectionInputArgs> = {}
): UseNativeChatBatchedProjectionInputArgs => ({
  messages,
  journalItems: undefined,
  journalSubmissions: undefined,
  latestTurn: undefined,
  sessionKey: 'session-a',
  criticalSession: false,
  ...overrides
})

describe('useNativeChatBatchedProjectionInput', () => {
  it('holds ordinary updates inside the short window and commits the latest snapshot once', () => {
    vi.useFakeTimers()
    const first = [message('a')]
    const { result, rerender } = renderHook(
      (input: UseNativeChatBatchedProjectionInputArgs) =>
        useNativeChatBatchedProjectionInput(input),
      { initialProps: props(first) }
    )
    expect(result.current.messages).toBe(first)
    const second = [...first, toolRunning('b')]
    act(() => {
      rerender(props(second))
    })
    expect(result.current.messages).toBe(first)
    const third = [...second, toolRunning('c')]
    let renders = 0
    act(() => {
      renders += 1
      rerender(props(third))
    })
    expect(result.current.messages).toBe(first)
    expect(renders).toBe(1)
    act(() => {
      vi.advanceTimersByTime(16)
    })
    expect(result.current.messages).toBe(third)
  })

  it('commits confirmation, permission, cancel, and error updates immediately inside the window', () => {
    vi.useFakeTimers()
    const initial = [message('start')]
    const hook = renderHook(
      (input: UseNativeChatBatchedProjectionInputArgs) =>
        useNativeChatBatchedProjectionInput(input),
      { initialProps: props(initial) }
    )
    const cases: {
      name: string
      messages: NativeChatMessage[]
      journalItems?: AgentJournalRenderItem[]
    }[] = [
      {
        name: 'confirmation',
        messages: [...initial],
        journalItems: [
          journal('q1', {
            kind: 'question',
            question: 'Continue?',
            options: [],
            resolution: {
              state: 'pending',
              selectedOptionId: null,
              resolvedBy: null,
              resolvedAt: null
            }
          })
        ]
      },
      {
        name: 'permission',
        messages: [...initial, toolRunning('perm')],
        journalItems: [
          journal('a1', {
            kind: 'approval',
            title: 'Run command?',
            detail: null,
            options: [],
            resolution: {
              state: 'pending',
              selectedOptionId: null,
              resolvedBy: null,
              resolvedAt: null
            }
          })
        ]
      },
      {
        name: 'cancel',
        messages: [
          ...initial,
          message('cancel-row', {
            role: 'system',
            blocks: [{ type: 'text', text: 'Conversation interrupted' }]
          })
        ]
      },
      {
        name: 'error',
        messages: [
          ...initial,
          message('error-row', {
            blocks: [{ type: 'tool-result', output: 'denied', callId: 'e', isError: true }]
          })
        ]
      }
    ]
    for (const [index, entry] of cases.entries()) {
      const sessionKey = `critical-${index}`
      const ordinary = [message(`ordinary-${index}`)]
      act(() => {
        hook.rerender(props(ordinary, { sessionKey }))
      })
      const pendingUpdate = [...ordinary, toolRunning(`pending-${index}`)]
      act(() => {
        hook.rerender(props(pendingUpdate, { sessionKey }))
      })
      expect(hook.result.current.messages).toBe(ordinary)
      act(() => {
        hook.rerender(
          props(entry.messages, {
            sessionKey,
            journalItems: entry.journalItems
          })
        )
      })
      expect(hook.result.current.messages).toBe(entry.messages)
      expect(hook.result.current.journalItems).toBe(entry.journalItems)
      act(() => {
        vi.advanceTimersByTime(32)
      })
      expect(hook.result.current.messages).toBe(entry.messages)
    }
  })

  it('commits immediately when the session reports a critical status', () => {
    vi.useFakeTimers()
    const first = [message('start')]
    const { result, rerender } = renderHook(
      (input: UseNativeChatBatchedProjectionInputArgs) =>
        useNativeChatBatchedProjectionInput(input),
      { initialProps: props(first) }
    )
    const updated = [...first, toolRunning('next')]
    act(() => {
      rerender(props(updated))
    })
    expect(result.current.messages).toBe(first)
    act(() => {
      rerender(props(updated, { criticalSession: true }))
    })
    expect(result.current.messages).toBe(updated)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('drops pending updates on rapid session switches without cross-session flush', () => {
    vi.useFakeTimers()
    const a0 = [message('a0')]
    const b0 = [message('b0')]
    const hook = renderHook(
      (input: UseNativeChatBatchedProjectionInputArgs) =>
        useNativeChatBatchedProjectionInput(input),
      { initialProps: props(a0, { sessionKey: 'a' }) }
    )
    const sessions: Record<'a' | 'b', NativeChatMessage[]> = { a: a0, b: b0 }
    const committed: Record<'a' | 'b', NativeChatMessage[]> = { a: a0, b: b0 }
    let active: 'a' | 'b' = 'a'
    for (let step = 0; step < 30; step += 1) {
      const pending = [...sessions[active], toolRunning(`pending-${active}-${step}`)]
      sessions[active] = pending
      act(() => {
        hook.rerender(props(pending, { sessionKey: active }))
      })
      expect(hook.result.current.messages).toBe(committed[active])
      active = active === 'a' ? 'b' : 'a'
      const switched = [...sessions[active], toolRunning(`switch-${active}-${step}`)]
      sessions[active] = switched
      committed[active] = switched
      act(() => {
        hook.rerender(props(switched, { sessionKey: active }))
      })
      expect(hook.result.current.messages).toBe(switched)
      act(() => {
        vi.advanceTimersByTime(100)
      })
      expect(hook.result.current.messages).toBe(switched)
    }
  })

  it('cleans up pending timers on blur and unmount', () => {
    vi.useFakeTimers()
    const first = [message('start')]
    const hook = renderHook(
      (input: UseNativeChatBatchedProjectionInputArgs) =>
        useNativeChatBatchedProjectionInput(input),
      { initialProps: props(first) }
    )
    const updated = [...first, toolRunning('b')]
    act(() => {
      hook.rerender(props(updated))
    })
    expect(hook.result.current.messages).toBe(first)
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(hook.result.current.messages).toBe(updated)
    expect(vi.getTimerCount()).toBe(0)
    const next = [...updated, toolRunning('c')]
    act(() => {
      hook.rerender(props(next))
    })
    expect(hook.result.current.messages).toBe(updated)
    hook.unmount()
    expect(vi.getTimerCount()).toBe(0)
    act(() => {
      vi.advanceTimersByTime(50)
    })
  })
  it('commits immediately when off-page latestTurn interrupts, fails, or cancels inside the window', () => {
    vi.useFakeTimers()
    const initial = [message('start')]
    const baseTurn = {
      itemId: 'turn-item',
      observedAt: 1,
      turn: { turnId: 'turn-1', state: 'running' as const }
    }
    const hook = renderHook(
      (input: UseNativeChatBatchedProjectionInputArgs) =>
        useNativeChatBatchedProjectionInput(input),
      { initialProps: props(initial, { latestTurn: baseTurn }) }
    )
    const criticalTurns = [
      { ...baseTurn, turn: { ...baseTurn.turn, state: 'interrupted' as const } },
      { ...baseTurn, turn: { ...baseTurn.turn, state: 'unverifiable' as const } },
      {
        ...baseTurn,
        turn: { ...baseTurn.turn, state: 'completed' as const, outcome: 'failure' as const }
      },
      {
        ...baseTurn,
        turn: { ...baseTurn.turn, state: 'completed' as const, outcome: 'cancellation' as const }
      }
    ]
    for (const [index, criticalTurn] of criticalTurns.entries()) {
      const sessionKey = `latest-turn-${index}`
      const ordinary = [message(`ordinary-turn-${index}`)]
      act(() => {
        hook.rerender(props(ordinary, { sessionKey, latestTurn: baseTurn }))
      })
      const pendingUpdate = [...ordinary, toolRunning(`pending-turn-${index}`)]
      act(() => {
        hook.rerender(props(pendingUpdate, { sessionKey, latestTurn: baseTurn }))
      })
      expect(hook.result.current.messages).toBe(ordinary)
      act(() => {
        hook.rerender(props(pendingUpdate, { sessionKey, latestTurn: criticalTurn }))
      })
      expect(hook.result.current.messages).toBe(pendingUpdate)
      expect(hook.result.current.latestTurn).toBe(criticalTurn)
      expect(vi.getTimerCount()).toBe(0)
      act(() => {
        vi.advanceTimersByTime(32)
      })
      expect(hook.result.current.messages).toBe(pendingUpdate)
    }
  })

  it('keeps ordinary non-critical latestTurn progress batched', () => {
    vi.useFakeTimers()
    const initial = [message('start')]
    const runningTurn = {
      itemId: 'turn-item',
      observedAt: 1,
      turn: { turnId: 'turn-1', state: 'running' as const }
    }
    const { result, rerender } = renderHook(
      (input: UseNativeChatBatchedProjectionInputArgs) =>
        useNativeChatBatchedProjectionInput(input),
      { initialProps: props(initial, { latestTurn: runningTurn }) }
    )
    const updated = [...initial, toolRunning('next')]
    const completedTurn = {
      ...runningTurn,
      turn: { ...runningTurn.turn, state: 'completed' as const, outcome: 'success' as const }
    }
    act(() => {
      rerender(props(updated, { latestTurn: completedTurn }))
    })
    expect(result.current.messages).toBe(initial)
    act(() => {
      vi.advanceTimersByTime(16)
    })
    expect(result.current.messages).toBe(updated)
    expect(result.current.latestTurn).toBe(completedTurn)
  })
})
