import { describe, expect, it } from 'vitest'
import type { NativeChatMessage } from '../../native-chat-types'
import {
  isNativeChatCompactCommandMessage,
  nativeChatSilentCompactTurnKeys
} from './native-chat-compact-turn'

function userMessage(
  id: string,
  text: string,
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage {
  return {
    id,
    role: 'user',
    blocks: [{ type: 'text', text }],
    timestamp: 1000,
    source: 'transcript',
    ...extra
  }
}

function systemMessage(
  id: string,
  text: string,
  blockExtra: Record<string, unknown> = {}
): NativeChatMessage {
  return {
    id,
    role: 'system',
    blocks: [{ type: 'text', text, ...blockExtra }],
    timestamp: 2000,
    source: 'transcript'
  }
}

function assistantMessage(
  id: string,
  text: string,
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    blocks: text ? [{ type: 'text', text }] : [],
    timestamp: 2000,
    source: 'transcript',
    ...extra
  }
}

describe('isNativeChatCompactCommandMessage', () => {
  it('matches structured /compact commands and bare plain-text /compact commands', () => {
    expect(isNativeChatCompactCommandMessage(userMessage('u1', '/compact'))).toBe(true)
    expect(isNativeChatCompactCommandMessage(userMessage('u2', '  /compact \n'))).toBe(true)
    expect(isNativeChatCompactCommandMessage(userMessage('u3', '/COMPACT'))).toBe(true)
    expect(
      isNativeChatCompactCommandMessage(
        userMessage('u4', '/compact 保留接口定义', { command: { name: 'compact' } })
      )
    ).toBe(true)
    expect(
      isNativeChatCompactCommandMessage(
        userMessage('u5', '/compact', { command: { name: 'compact' } })
      )
    ).toBe(true)
  })

  it('does not match natural-language /compact questions, ordinary messages, other slash commands, or unsent deliveries', () => {
    expect(
      isNativeChatCompactCommandMessage(userMessage('u0', '/compact 是什么意思？请解释这个命令'))
    ).toBe(false)
    expect(
      isNativeChatCompactCommandMessage(userMessage('u0b', '/compact what does this do?'))
    ).toBe(false)
    expect(isNativeChatCompactCommandMessage(userMessage('u1', '请帮我执行 /compact'))).toBe(false)
    expect(isNativeChatCompactCommandMessage(userMessage('u2', '/clear'))).toBe(false)
    expect(isNativeChatCompactCommandMessage(userMessage('u3', '/help'))).toBe(false)
    expect(isNativeChatCompactCommandMessage(userMessage('u4', '/compaction'))).toBe(false)
    expect(isNativeChatCompactCommandMessage(userMessage('u5', '/compact-status'))).toBe(false)
    expect(isNativeChatCompactCommandMessage(userMessage('u6', '/compact', { unsent: true }))).toBe(
      false
    )
    expect(isNativeChatCompactCommandMessage(assistantMessage('a1', '/compact'))).toBe(false)
  })
})

describe('nativeChatSilentCompactTurnKeys', () => {
  it('silences a settled blank compact turn while keeping divider-only content', () => {
    const messages = [
      userMessage('compact-u1', '/compact', { command: { name: 'compact' } }),
      systemMessage('compact-s1', 'Context compacted', { presentation: 'compaction' })
    ]
    const silent = nativeChatSilentCompactTurnKeys({
      messages,
      turnKeys: ['compact-u1', 'compact-u1'],
      completedByTurn: {
        'compact-u1': { thinking: false, startedAt: 1000, workedSeconds: 38, verdict: 'success' }
      }
    })
    expect(silent.has('compact-u1')).toBe(true)
  })

  it('hides an automatic divider-only bar but retains errors and extra results', () => {
    const boundary = systemMessage('b', 'Context compacted', { presentation: 'compaction' })
    const input = {
      messages: [boundary],
      turnKeys: ['auto'],
      completedByTurn: { auto: { thinking: false, startedAt: 1000, workedSeconds: 38 } }
    }
    expect(nativeChatSilentCompactTurnKeys(input).has('auto')).toBe(true)
    expect(nativeChatSilentCompactTurnKeys({ ...input, keepsTurn: () => true }).size).toBe(0)
    const error = systemMessage('err', 'Failed', { tone: 'error' })
    const tool = assistantMessage('tool', '', {
      blocks: [{ type: 'tool-call', name: 'Read', callId: 'call', input: {} }]
    })
    for (const extra of [error, tool]) {
      expect(
        nativeChatSilentCompactTurnKeys({
          ...input,
          messages: [boundary, extra],
          turnKeys: ['auto', 'auto']
        }).size
      ).toBe(0)
    }
  })

  it('silences an active compact turn status bar so the live activity line owns the indicator', () => {
    const messages = [userMessage('compact-u1', '/compact', { command: { name: 'compact' } })]
    const silent = nativeChatSilentCompactTurnKeys({
      messages,
      turnKeys: ['compact-u1'],
      completedByTurn: {},
      liveTurnKey: 'compact-u1',
      isWorking: true
    })
    expect(silent.has('compact-u1')).toBe(true)
  })

  it('never silences failed or interrupted compact turns', () => {
    const failedMessages = [
      userMessage('compact-u1', '/compact', { command: { name: 'compact' } }),
      systemMessage('compact-e1', 'Compaction failed', { tone: 'error' })
    ]
    expect(
      nativeChatSilentCompactTurnKeys({
        messages: failedMessages,
        turnKeys: ['compact-u1', 'compact-u1'],
        completedByTurn: {
          'compact-u1': { thinking: false, startedAt: 1000, workedSeconds: 5, verdict: 'failure' }
        }
      }).has('compact-u1')
    ).toBe(false)

    expect(
      nativeChatSilentCompactTurnKeys({
        messages: [userMessage('compact-u2', '/compact')],
        turnKeys: ['compact-u2'],
        completedByTurn: {
          'compact-u2': {
            thinking: false,
            startedAt: 1000,
            workedSeconds: 2,
            verdict: 'cancellation'
          }
        }
      }).has('compact-u2')
    ).toBe(false)
  })

  it('does not silence a compact turn when the assistant outputs meaningful prose or tool calls', () => {
    const messages = [
      userMessage('compact-u1', '/compact', { command: { name: 'compact' } }),
      assistantMessage('compact-a1', 'Summary of preserved API contracts.'),
      systemMessage('compact-s1', 'Context compacted', { presentation: 'compaction' })
    ]
    expect(
      nativeChatSilentCompactTurnKeys({
        messages,
        turnKeys: ['compact-u1', 'compact-u1', 'compact-u1'],
        completedByTurn: {
          'compact-u1': { thinking: false, startedAt: 1000, workedSeconds: 12, verdict: 'success' }
        }
      }).has('compact-u1')
    ).toBe(false)
  })

  it('does not silence a compact turn that contains visible ordinary system prose alongside the compaction divider', () => {
    const messages = [
      userMessage('compact-u1', '/compact', { command: { name: 'compact' } }),
      systemMessage('compact-notice', 'Important provider notice'),
      systemMessage('compact-s1', 'Context compacted', { presentation: 'compaction' })
    ]
    expect(
      nativeChatSilentCompactTurnKeys({
        messages,
        turnKeys: ['compact-u1', 'compact-u1', 'compact-u1'],
        completedByTurn: {
          'compact-u1': { thinking: false, startedAt: 1000, workedSeconds: 12, verdict: 'success' }
        }
      }).has('compact-u1')
    ).toBe(false)
  })

  it('does not silence a normal user turn that happened to auto-compact mid-turn', () => {
    const messages = [
      userMessage('normal-u1', 'Fix the login bug'),
      systemMessage('compact-s1', 'Context compacted', { presentation: 'compaction' }),
      assistantMessage('normal-a1', 'Done.')
    ]
    expect(
      nativeChatSilentCompactTurnKeys({
        messages,
        turnKeys: ['normal-u1', 'normal-u1', 'normal-u1'],
        completedByTurn: {
          'normal-u1': { thinking: false, startedAt: 1000, workedSeconds: 20, verdict: 'success' }
        }
      }).has('normal-u1')
    ).toBe(false)
  })
})
