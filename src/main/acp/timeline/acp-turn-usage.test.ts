import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ANTIGRAVITY_ACP_DIALECT } from '../acp-dialects/antigravity-dialect'
import { GENERIC_ACP_DIALECT } from '../acp-dialects/acp-dialect'
import { PromptResponseSchema } from '../generated/acp-protocol.generated'
import { antigravityJournalUsageEvent } from '../../antigravity-usage/journal-usage-event'
import {
  messageFixture,
  target
} from '../../native-chat/agent-session-journal/journal-sql-message.test-fixture'
import { decideProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-decision'
import { createLegacyProviderTimelineIdentityScheme } from '../../native-chat/agent-session-timeline/provider-timeline-identity'
import {
  ProviderTimelineRows,
  providerKey
} from '../../native-chat/agent-session-timeline/provider-timeline-rows'
import { ProviderTimelineState } from '../../native-chat/agent-session-timeline/provider-timeline-state'
import { AcpTimelineTranslator } from './acp-timeline-translator'

const SESSION = 'session-1'
const RESPONSE = PromptResponseSchema.parse({
  stopReason: 'cancelled',
  usage: {
    inputTokens: 100,
    cachedReadTokens: 20,
    cachedWriteTokens: 10,
    outputTokens: 22,
    thoughtTokens: 17,
    totalTokens: 152
  }
})

it('reads captured agy turn consumption separately from its context occupancy', () => {
  const frames = readFileSync(
    join(import.meta.dirname, '../fixtures/antigravity-v1.5.9-empty-output-retries.jsonl'),
    'utf8'
  )
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line).message)
  let model = 'gemini-at-send'
  const lane = new AcpTimelineTranslator({
    sessionId: SESSION,
    dialect: ANTIGRAVITY_ACP_DIALECT,
    currentModel: () => model
  })
  lane.openPrompt('first', 1)
  const updates = frames
    .filter((frame) => frame.method === 'session/update')
    .flatMap((frame) => lane.notification(frame.method, { ...frame.params, sessionId: SESSION }, 2))
  expect(updates.some((event) => event.type === 'turn.usage')).toBe(false)
  expect(updates.filter((event) => event.type === 'context.usage')).toHaveLength(3)
  model = 'different-model'
  const response = PromptResponseSchema.parse(frames.at(-1).result)
  const events = lane.promptResult('first', response, 3)
  const usage = events.find((event) => event.type === 'turn.usage')
  expect(usage).toEqual({
    type: 'turn.usage',
    turn: 'prompt:first',
    usage: {
      scope: 'turn',
      provider: 'antigravity',
      model: 'gemini-at-send',
      tokens: {
        inputTokens: 30,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        outputTokens: 5
      }
    }
  })
  expect(events.find((event) => event.type === 'turn.end')).toMatchObject({ outcome: 'success' })
})

it('persists late usage once on the stopped turn, without relighting it or billing the next turn', async () => {
  const fixture = messageFixture()
  const rows = new ProviderTimelineRows({
    scheme: createLegacyProviderTimelineIdentityScheme({
      agent: 'antigravity',
      sessionId: target.sessionId
    }),
    generation: 'generation',
    namespace: SESSION
  })
  const first = rows.turn(providerKey('prompt:first'))
  const second = rows.turn(providerKey('prompt:second'))
  for (const [index, row] of [first, second].entries()) {
    fixture.seedItem({
      itemId: row.itemId,
      revision: 0,
      sequence: 7 + index,
      observedAt: 10,
      turnScope: { kind: 'thread' },
      body: {
        kind: 'turn',
        turnId: row.turnId,
        state: index === 0 ? 'interrupted' : 'running',
        ...(index === 0 ? { outcome: 'cancellation' as const, completedAt: 10 } : {}),
        contextUsage: { window: { tokens: 200000, capturedAt: 1 } }
      }
    })
  }
  let model = 'gemini-at-send'
  const lane = new AcpTimelineTranslator({
    sessionId: SESSION,
    dialect: ANTIGRAVITY_ACP_DIALECT,
    currentModel: () => model
  })
  lane.openPrompt('first', 1)
  lane.promptFailed('first', new Error('stopped connection'), 10)
  model = 'different-model'
  lane.openPrompt('second', 11)
  try {
    for (let repeat = 0; repeat < 2; repeat++) {
      const events = lane.promptResult('first', RESPONSE, 12)
      expect(events).toHaveLength(1)
      const event = events[0]!
      if (event.type !== 'turn.usage') {
        throw new Error('missing turn accounting')
      }
      const decision = decideProviderTimelineEvent(
        {
          context: {
            sessionId: target.sessionId,
            agent: 'antigravity',
            generation: 'generation',
            rows
          },
          state: new ProviderTimelineState(),
          serial: () => 1
        },
        event
      )
      const result = await fixture.commitCommands([
        {
          target,
          operation: {
            kind: 'steps',
            steps: (decision.writes ?? []).map((write) => ({
              kind: 'resolved-item',
              reservedBytes: write.reservedBytes,
              resolution: write.resolution,
              options: { ...write.options, fence: 1 }
            }))
          }
        }
      ])
      expect(result.outcomes[0]).toMatchObject({ committed: true })
    }
    const saved = fixture.item(first.itemId)
    expect(saved?.body).toMatchObject({
      state: 'interrupted',
      outcome: 'cancellation',
      contextUsage: { window: { tokens: 200000, capturedAt: 1 } }
    })
    expect(antigravityJournalUsageEvent(target.sessionId, first.itemId, saved)).toMatchObject({
      model: 'gemini-at-send',
      inputTokens: 100,
      cachedInputTokens: 20,
      cacheWriteTokens: 10,
      outputTokens: 22,
      totalTokens: 152,
      costUsd: null
    })
    expect(fixture.item(second.itemId)?.body).not.toHaveProperty('tokenUsage')
    expect(fixture.db.prepare('SELECT COUNT(*) AS count FROM journal_items').get()).toEqual({
      count: 2
    })
    expect(lane.promptResult('unrelated', RESPONSE, 13)).toEqual([])
  } finally {
    fixture.db.close()
  }
})

it('keeps absent reports unknown and does not apply agy accounting to other dialects', () => {
  for (const usage of [undefined, null]) {
    const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: ANTIGRAVITY_ACP_DIALECT })
    lane.openPrompt('first', 1)
    expect(
      lane
        .promptResult('first', { stopReason: 'end_turn', usage }, 2)
        .some((event) => event.type === 'turn.usage')
    ).toBe(false)
  }
  const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: GENERIC_ACP_DIALECT })
  lane.openPrompt('first', 1)
  expect(lane.promptResult('first', RESPONSE, 2).some((event) => event.type === 'turn.usage')).toBe(
    false
  )
})

it('preserves the measured agy 1.5.24 total with thought tokens already inside output', () => {
  const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: ANTIGRAVITY_ACP_DIALECT })
  const records = [
    { totalTokens: 9549, inputTokens: 9523, cachedReadTokens: 0 },
    { totalTokens: 9657, inputTokens: 2165, cachedReadTokens: 7466 }
  ].map((counts, index) => {
    const id = `turn-${index}`
    lane.openPrompt(id, 1)
    const response = PromptResponseSchema.parse({
      stopReason: 'end_turn',
      usage: { ...counts, outputTokens: 26, thoughtTokens: 24, cachedWriteTokens: 0 }
    })
    const event = lane.promptResult(id, response, 2).find((entry) => entry.type === 'turn.usage')
    return antigravityJournalUsageEvent('session', id, {
      body: { kind: 'turn', state: 'completed', completedAt: 2, tokenUsage: event?.usage }
    })
  })
  expect(records).toMatchObject([
    { inputTokens: 9523, cachedInputTokens: 0, outputTokens: 26, totalTokens: 9549 },
    { inputTokens: 2165, cachedInputTokens: 7466, outputTokens: 26, totalTokens: 9657 }
  ])
})
