import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentJournalRenderItem } from '../../../agent-session/journal/agent-session-journal-types'
import type { NativeChatMessage } from '../../native-chat-types'
import {
  isCriticalNativeChatJournalUpdate,
  isCriticalNativeChatLatestTurnUpdate,
  isCriticalNativeChatMessage,
  isCriticalNativeChatTranscriptLifecycle,
  isCriticalNativeChatUpdate
} from './native-chat-critical-update'
import { NativeChatUpdateBatcher } from './native-chat-update-batcher'

afterEach(() => {
  vi.useRealTimers()
})

describe('NativeChatUpdateBatcher', () => {
  it('coalesces ordinary updates into one short-window flush', () => {
    vi.useFakeTimers()
    const flushes: [number, string][] = []
    const batcher = new NativeChatUpdateBatcher<number>({
      onFlush: (value, key) => flushes.push([value, key])
    })
    expect(batcher.submit('a', 1)).toBe(false)
    expect(batcher.submit('a', 2)).toBe(false)
    vi.advanceTimersByTime(15)
    expect(flushes).toEqual([])
    vi.advanceTimersByTime(1)
    expect(flushes).toEqual([[2, 'a']])
    vi.advanceTimersByTime(100)
    expect(flushes).toEqual([[2, 'a']])
    batcher.dispose()
  })

  it('flushes urgent updates synchronously and cancels the pending window', () => {
    vi.useFakeTimers()
    const flushes: string[] = []
    const batcher = new NativeChatUpdateBatcher<string>({
      onFlush: (value) => flushes.push(value)
    })
    batcher.submit('a', 'ordinary')
    expect(batcher.submit('a', 'critical', true)).toBe(true)
    expect(flushes).toEqual(['critical'])
    expect(vi.getTimerCount()).toBe(0)
    expect(batcher.flush()).toBe(false)
    vi.advanceTimersByTime(50)
    expect(flushes).toEqual(['critical'])
  })

  it('drops pending data for another session on switch, cancel, and dispose', () => {
    vi.useFakeTimers()
    const flushes: [string, string][] = []
    const batcher = new NativeChatUpdateBatcher<string>({
      onFlush: (value, key) => flushes.push([key, value])
    })
    batcher.submit('a', 'stale-a')
    batcher.submit('b', 'fresh-b')
    vi.advanceTimersByTime(16)
    expect(flushes).toEqual([['b', 'fresh-b']])
    batcher.submit('a', 'cancelled')
    batcher.cancel()
    vi.advanceTimersByTime(16)
    expect(flushes).toEqual([['b', 'fresh-b']])
    batcher.submit('a', 'disposed')
    batcher.dispose()
    vi.advanceTimersByTime(16)
    expect(flushes).toEqual([['b', 'fresh-b']])
  })
})

const base = (id: string): NativeChatMessage => ({
  id,
  role: 'assistant',
  timestamp: 1,
  source: 'transcript',
  blocks: []
})

describe('critical projection updates', () => {
  it('recognizes confirmation, permission, cancellation, and failure events as immediate', () => {
    const normal: NativeChatMessage = {
      ...base('normal'),
      blocks: [
        {
          type: 'tool-call',
          name: 'Read',
          input: {},
          callId: 'r',
          state: 'running'
        }
      ]
    }
    expect(isCriticalNativeChatMessage(normal)).toBe(false)
    expect(
      isCriticalNativeChatMessage({
        ...base('prose'),
        blocks: [{ type: 'text', text: 'failed errors' }]
      })
    ).toBe(false)
    expect(
      isCriticalNativeChatMessage({
        ...base('confirm'),
        blocks: [{ type: 'tool-call', name: 'AskUserQuestion', input: {}, callId: 'q' }]
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatMessage({
        ...base('permission'),
        blocks: [{ type: 'tool-call', name: 'PermissionRequest', input: {}, callId: 'p' }]
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatMessage({
        ...base('cancel'),
        role: 'system',
        blocks: [{ type: 'text', text: 'Conversation interrupted' }]
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatMessage({
        ...base('error'),
        blocks: [{ type: 'tool-result', output: 'failed', callId: 'e', isError: true }]
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatMessage({
        ...base('failed-call'),
        blocks: [{ type: 'tool-call', name: 'Read', input: {}, callId: 'e', state: 'failed' }]
      })
    ).toBe(true)
  })

  it('detects critical appends and journal prompts but not ordinary tool ticks', () => {
    const normal: NativeChatMessage = {
      ...base('normal'),
      blocks: [{ type: 'text', text: 'Running' }]
    }
    const updated: NativeChatMessage = {
      ...normal,
      blocks: [{ type: 'text', text: 'Running more' }]
    }
    expect(isCriticalNativeChatUpdate([normal], [normal, updated])).toBe(false)
    const critical: NativeChatMessage = {
      ...base('failed'),
      blocks: [
        {
          type: 'tool-call',
          name: 'Read',
          input: {},
          callId: 'x',
          state: 'failed',
          endedAs: 'interrupted'
        }
      ]
    }
    expect(isCriticalNativeChatUpdate([normal], [normal, critical])).toBe(true)
    const journal = (body: AgentJournalRenderItem['body']): AgentJournalRenderItem => ({
      itemId: 'item',
      revision: 1,
      sequence: 1,
      observedAt: 1,
      body
    })
    const toolItem = journal({
      kind: 'tool-call',
      name: 'Read',
      input: {},
      state: 'running'
    })
    const approvalItem = journal({
      kind: 'approval',
      title: 'Allow?',
      detail: null,
      options: [],
      resolution: { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null }
    })
    const interruptedTurn = journal({
      kind: 'turn',
      turnId: 'turn',
      state: 'interrupted'
    })
    expect(isCriticalNativeChatJournalUpdate([toolItem], [toolItem])).toBe(false)
    expect(isCriticalNativeChatJournalUpdate([toolItem], [toolItem, approvalItem])).toBe(true)
    expect(isCriticalNativeChatJournalUpdate([toolItem], [toolItem, interruptedTurn])).toBe(true)
  })
})

describe('latest turn and transcript lifecycle critical signals', () => {
  it('treats off-page interrupted, unverifiable, failed, and cancelled turns as immediate', () => {
    const base = {
      itemId: 'turn-item',
      observedAt: 1,
      turn: { turnId: 'turn-1', state: 'running' as const }
    }
    expect(
      isCriticalNativeChatLatestTurnUpdate(base, {
        ...base,
        turn: { ...base.turn, state: 'interrupted' }
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatLatestTurnUpdate(base, {
        ...base,
        turn: { ...base.turn, state: 'unverifiable' }
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatLatestTurnUpdate(base, {
        ...base,
        turn: { ...base.turn, state: 'completed', outcome: 'failure' }
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatLatestTurnUpdate(base, {
        ...base,
        turn: { ...base.turn, state: 'completed', outcome: 'cancellation' }
      })
    ).toBe(true)
    expect(
      isCriticalNativeChatLatestTurnUpdate(base, {
        ...base,
        turn: { ...base.turn, state: 'completed', outcome: 'success' }
      })
    ).toBe(false)
    expect(isCriticalNativeChatLatestTurnUpdate(base, base)).toBe(false)
    expect(
      isCriticalNativeChatLatestTurnUpdate(undefined, {
        ...base,
        turn: { ...base.turn, state: 'interrupted' }
      })
    ).toBe(true)
  })

  it('treats an interrupted transcript lifecycle as a critical session signal', () => {
    expect(
      isCriticalNativeChatTranscriptLifecycle({ state: 'interrupted', turnId: 't', timestamp: 1 })
    ).toBe(true)
    expect(
      isCriticalNativeChatTranscriptLifecycle({ state: 'working', turnId: 't', timestamp: 1 })
    ).toBe(false)
    expect(
      isCriticalNativeChatTranscriptLifecycle({ state: 'completed', turnId: 't', timestamp: 1 })
    ).toBe(false)
    expect(isCriticalNativeChatTranscriptLifecycle(undefined)).toBe(false)
  })
})
