import { expect, it } from 'vitest'
import { antigravityJournalUsageEvent } from './journal-usage-event'

it('never bills context occupancy or partial request counters as completed turn consumption', () => {
  const turn = {
    kind: 'turn',
    state: 'completed',
    completedAt: 1_796_200_000_000,
    contextUsage: { used: { kind: 'estimate', usage: { inputTokens: 99000 } } }
  }
  expect(antigravityJournalUsageEvent('session', 'turn', { body: turn })).toMatchObject({
    totalTokens: null,
    inputTokens: null,
    costUsd: null,
    model: null
  })
  const tokens = {
    inputTokens: 100,
    cacheReadInputTokens: 20,
    cacheCreationInputTokens: 10,
    outputTokens: 5
  }
  expect(
    antigravityJournalUsageEvent('session', 'turn', {
      body: { ...turn, tokenUsage: { scope: 'turn', model: 'reported-model', tokens } }
    })
  ).toMatchObject({
    inputTokens: 100,
    cachedInputTokens: 20,
    cacheWriteTokens: 10,
    outputTokens: 5,
    totalTokens: 135,
    model: 'reported-model'
  })
  expect(
    antigravityJournalUsageEvent('session', 'turn', { body: { ...turn, state: 'interrupted' } })
      ?.totalTokens
  ).toBeNull()
  expect(
    antigravityJournalUsageEvent('session', 'turn', { body: { ...turn, state: 'running' } })
  ).toBeNull()
  expect(
    antigravityJournalUsageEvent('session', 'turn', {
      body: { ...turn, tokenUsage: { scope: 'last-request', tokens } }
    })?.totalTokens
  ).toBeNull()
  expect(
    antigravityJournalUsageEvent('session', 'turn', {
      body: { ...turn, tokenUsage: { scope: 'turn', tokens: { ...tokens, outputTokens: -1 } } }
    })?.totalTokens
  ).toBeNull()
})
