import { expect, test } from 'vitest'
import { CodexTurnTokenUsage, readCodexTokenCounts } from './codex-turn-token-usage'

const first = {
  turnId: 'first',
  tokenUsage: {
    total: { inputTokens: 1000, cachedInputTokens: 800, outputTokens: 100 },
    last: { inputTokens: 1000, cachedInputTokens: 800, outputTokens: 100 }
  }
}
const second = {
  turnId: 'second',
  tokenUsage: {
    total: { inputTokens: 4000, cachedInputTokens: 3000, outputTokens: 400 },
    last: { inputTokens: 3000, cachedInputTokens: 2200, outputTokens: 300 }
  }
}

test('counts each request once, subtracts cached input, and excludes prior turns after resume', () => {
  const reader = new CodexTurnTokenUsage()
  expect(reader.read(first)?.scope).toBe('last-request')
  reader.start('second', { model: 'new-model', provider: 'selected-provider' })
  expect(reader.read(second)).toEqual({
    scope: 'turn',
    model: 'new-model',
    provider: 'selected-provider',
    tokens: {
      inputTokens: 800,
      cacheReadInputTokens: 2200,
      cacheCreationInputTokens: 0,
      outputTokens: 300
    }
  })
  expect(reader.read(second)?.tokens.inputTokens).toBe(800)
  expect(reader.read(first)).toBeNull()
  const next = {
    turnId: 'second',
    tokenUsage: {
      total: { inputTokens: 9000, cachedInputTokens: 7000, outputTokens: 900 },
      last: { inputTokens: 5000, cachedInputTokens: 4000, outputTokens: 500 }
    }
  }
  expect(reader.read(next)?.tokens).toEqual({
    inputTokens: 1800,
    cacheReadInputTokens: 6200,
    cacheCreationInputTokens: 0,
    outputTokens: 800
  })
  expect(reader.read({ ...first, turnId: 'second' })?.scope).toBe('last-request')
})

test('first live turn removes historical cumulative spend and missing fields remain unknown', () => {
  const reader = new CodexTurnTokenUsage()
  reader.start('second', { model: 'selected' })
  expect(reader.read(second)?.tokens).toEqual({
    inputTokens: 800,
    cacheReadInputTokens: 2200,
    cacheCreationInputTokens: 0,
    outputTokens: 300
  })
  expect(readCodexTokenCounts({ inputTokens: 100 })).toBeNull()
  expect(
    readCodexTokenCounts({ inputTokens: 18183, cachedInputTokens: 76832, outputTokens: 131 })
  ).toEqual({
    inputTokens: 18183,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 76832,
    outputTokens: 131
  })
  expect(readCodexTokenCounts({ inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 })).toEqual({
    inputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    outputTokens: 0
  })
})

test('cache writes partition cached input without double-counting or accepting impossible counts', () => {
  expect(
    readCodexTokenCounts({
      inputTokens: 100,
      cachedInputTokens: 80,
      cacheWriteInputTokens: 20,
      outputTokens: 5
    })
  ).toEqual({
    inputTokens: 20,
    cacheReadInputTokens: 60,
    cacheCreationInputTokens: 20,
    outputTokens: 5
  })
  expect(
    readCodexTokenCounts({
      inputTokens: 100,
      cachedInputTokens: 10,
      cacheWriteInputTokens: 20,
      outputTokens: 5
    })
  ).toBeNull()
})
