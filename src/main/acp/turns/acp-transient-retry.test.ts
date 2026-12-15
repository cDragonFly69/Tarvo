import { describe, expect, it, vi } from 'vitest'
import type { ProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-event'
import { ANTIGRAVITY_ACP_DIALECT } from '../acp-dialects/antigravity-dialect'
import type { AcpStructuredLane } from '../journal/acp-structured-lane'
import { AcpTimelineTranslator } from '../timeline/acp-timeline-translator'
import { AcpStructuredTurns } from './acp-structured-turns'
import type { AcpDispatchSettlement, AcpStructuredTurnsDeps } from './acp-turn-dispatch-contract'

const CONNECTION_CLOSED_NOTICE =
  '⚠ agent executor error: generating and executing: Error 0, Message: net::ERR_CONNECTION_CLOSED, Status: , Details: []'

function createHarness(
  onPrompt: (attempt: number, translator: AcpTimelineTranslator) => Promise<{ stopReason: string }>
) {
  let now = 1_000
  const events: ProviderTimelineEvent[] = []
  const settlements: AcpDispatchSettlement[] = []
  const translator = new AcpTimelineTranslator({
    sessionId: 'root',
    dialect: ANTIGRAVITY_ACP_DIALECT,
    agentName: 'Antigravity'
  })
  const lane = {
    translator,
    openTurnId: null,
    agentTurn: { end: vi.fn(), endUnasked: vi.fn(() => false) },
    apply: (batch: readonly ProviderTimelineEvent[]) => {
      events.push(...batch)
    },
    whenTurnLeaves: () => Promise.resolve(),
    beginCommand: vi.fn(),
    forgetCommand: vi.fn()
  } as unknown as AcpStructuredLane

  let attempts = 0
  const prompt = vi.fn(() => {
    attempts += 1
    return onPrompt(attempts, translator)
  })
  const cancel = vi.fn(() => Promise.resolve())
  const deps: AcpStructuredTurnsDeps = {
    connection: { prompt, cancel },
    withdrawRequests: vi.fn(),
    lane,
    agentName: 'Antigravity',
    compaction: {
      spec: { dialect: ANTIGRAVITY_ACP_DIALECT }
    } as AcpStructuredTurnsDeps['compaction'],
    now: () => {
      now += 10
      return now
    },
    settle: (settlement) => {
      settlements.push(settlement)
    },
    sessionLost: vi.fn(),
    transientRetry: { maxRetries: 2, baseDelayMs: 5 }
  }
  const turns = new AcpStructuredTurns(deps)
  return { turns, translator, events, settlements, prompt, cancel }
}

function sendNotice(translator: AcpTimelineTranslator, text: string, at: number) {
  return translator.notification(
    'session/update',
    {
      sessionId: 'root',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
    },
    at
  )
}

describe('AcpStructuredTurns transient transport retry', () => {
  it('retries a transient Error 0 drop after thinking and finishes cleanly when retry succeeds', async () => {
    const harness = createHarness(async (attempt, translator) => {
      if (attempt === 1) {
        harness.events.push(
          ...translator.notification(
            'session/update',
            {
              sessionId: 'root',
              update: {
                sessionUpdate: 'agent_thought_chunk',
                content: { type: 'text', text: 'Thinking before network drop...' }
              }
            },
            1_010
          )
        )
        harness.events.push(...sendNotice(translator, CONNECTION_CLOSED_NOTICE, 1_020))
        return { stopReason: 'end_turn' }
      }
      harness.events.push(...sendNotice(translator, 'Recovered answer', 1_050))
      return { stopReason: 'end_turn' }
    })

    harness.turns.dispatch({
      clientMessageId: 'msg-1',
      prompt: [{ type: 'text', text: 'hello' }],
      requestedAt: 1_000
    })
    await harness.turns.whenIdle()

    expect(harness.prompt).toHaveBeenCalledTimes(2)
    const statusUpdates = harness.events.filter(
      (event) => event.type === 'item.update' && event.body.kind === 'status'
    )
    expect(statusUpdates.at(-1)).toMatchObject({
      type: 'item.update',
      item: 'turn-failure:prompt:msg-1',
      body: {
        kind: 'status',
        tone: 'warning',
        failure: { kind: 'providerRetrying', retry: { attempt: 1, maxRetries: 2 } }
      }
    })
    const turnEnds = harness.events.filter((event) => event.type === 'turn.end')
    expect(turnEnds).toHaveLength(1)
    expect(turnEnds[0]).toMatchObject({ type: 'turn.end', outcome: 'success' })
  })

  it('does not auto-retry after a tool call has already started in the turn', async () => {
    const harness = createHarness(async (_attempt, translator) => {
      harness.events.push(
        ...translator.notification(
          'session/update',
          {
            sessionId: 'root',
            update: {
              sessionUpdate: 'tool_call',
              toolCallId: 'call-1',
              title: 'Run command',
              kind: 'execute',
              status: 'in_progress'
            }
          },
          1_010
        )
      )
      harness.events.push(...sendNotice(translator, CONNECTION_CLOSED_NOTICE, 1_020))
      return { stopReason: 'end_turn' }
    })

    harness.turns.dispatch({
      clientMessageId: 'msg-tool',
      prompt: [{ type: 'text', text: 'run' }],
      requestedAt: 1_000
    })
    await harness.turns.whenIdle()

    expect(harness.prompt).toHaveBeenCalledTimes(1)
    const turnEnds = harness.events.filter((event) => event.type === 'turn.end')
    expect(turnEnds).toHaveLength(1)
    expect(turnEnds[0]).toMatchObject({ type: 'turn.end', outcome: 'failure' })
  })

  it('stops retrying after maxRetries and preserves the final error status', async () => {
    const harness = createHarness(async (attempt, translator) => {
      harness.events.push(...sendNotice(translator, CONNECTION_CLOSED_NOTICE, 1_000 + attempt * 10))
      return { stopReason: 'end_turn' }
    })

    harness.turns.dispatch({
      clientMessageId: 'msg-exhaust',
      prompt: [{ type: 'text', text: 'hello' }],
      requestedAt: 1_000
    })
    await harness.turns.whenIdle()

    expect(harness.prompt).toHaveBeenCalledTimes(3)
    const statusUpdates = harness.events.filter(
      (event) => event.type === 'item.update' && event.body.kind === 'status'
    )
    expect(statusUpdates.at(-1)).toMatchObject({
      type: 'item.update',
      item: 'turn-failure:prompt:msg-exhaust',
      body: {
        kind: 'status',
        tone: 'error',
        text: 'Connection to Google was interrupted (net::ERR_CONNECTION_CLOSED). Check your network or proxy and try again.'
      }
    })
    const turnEnds = harness.events.filter((event) => event.type === 'turn.end')
    expect(turnEnds).toHaveLength(1)
    expect(turnEnds[0]).toMatchObject({ type: 'turn.end', outcome: 'failure' })
  })

  it('cancels a pending retry immediately when stop is requested during backoff', async () => {
    const harness = createHarness(async (_attempt, translator) => {
      harness.events.push(...sendNotice(translator, CONNECTION_CLOSED_NOTICE, 1_010))
      return { stopReason: 'end_turn' }
    })
    // Use a longer delay so stop() lands squarely inside backoff.
    ;(
      harness.turns as unknown as {
        deps: AcpStructuredTurnsDeps
      }
    ).deps.transientRetry = { maxRetries: 2, baseDelayMs: 5_000 }

    harness.turns.dispatch({
      clientMessageId: 'msg-stop',
      prompt: [{ type: 'text', text: 'hello' }],
      requestedAt: 1_000
    })
    await Promise.resolve()
    await Promise.resolve()

    harness.turns.stop(1_050)
    await harness.turns.whenIdle()

    expect(harness.prompt).toHaveBeenCalledTimes(1)
    const turnEnds = harness.events.filter((event) => event.type === 'turn.end')
    expect(turnEnds).toHaveLength(1)
    expect(turnEnds[0]).toMatchObject({
      type: 'turn.end',
      state: 'interrupted',
      outcome: 'cancellation'
    })
  })
})
