import { afterEach, expect, test, vi } from 'vitest'
import {
  codexUsageAggregation,
  type CodexUsageMetric
} from '../../codex-usage/codex-usage-aggregation'
import { museUsageAggregation } from '../../muse-usage/muse-usage-aggregation'
import {
  openCodeUsageAggregation,
  type OpenCodeUsageMetric
} from '../../opencode-usage/opencode-usage-aggregation'
import type { MuseUsageMetric } from '../../muse-usage/types'
import { aggregateUsageEventsWithRust } from './rust-usage-aggregation'

const NOW_MS = Date.parse('2026-12-07T00:00:00.000Z')
const BASE_EVENT = {
  sessionId: 'session-1',
  timestamp: '2026-12-06T12:00:00.000Z',
  day: '2026-12-06',
  model: 'gpt-5',
  projectKey: 'proj-a',
  projectLabel: 'Project A',
  repoId: 'repo-1',
  worktreeId: 'wt-1',
  inputTokens: 120,
  cachedInputTokens: 30,
  outputTokens: 45,
  reasoningOutputTokens: 10,
  totalTokens: 195
}

afterEach(() => {
  vi.useRealTimers()
})

test('Rust stdin usage aggregation matches JS rollups across codex, opencode, and muse', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW_MS)
  const codexEvents = [
    {
      ...BASE_EVENT,
      hasInferredPricing: false,
      longContextInputTokens: 0,
      longContextCachedInputTokens: 0,
      longContextOutputTokens: 0
    },
    {
      ...BASE_EVENT,
      sessionId: 'session-2',
      timestamp: '2026-12-06T13:00:00.000Z',
      model: null,
      hasInferredPricing: true,
      longContextInputTokens: 50,
      longContextCachedInputTokens: 5,
      longContextOutputTokens: 12
    }
  ]
  const rustCodex = await aggregateUsageEventsWithRust<
    (typeof codexEvents)[number],
    CodexUsageMetric
  >('codex', codexEvents, 'retained', { nowMs: NOW_MS, locale: 'en-US' })
  expect(rustCodex).toEqual(codexUsageAggregation.aggregate(codexEvents, 'retained'))

  const opencodeEvents = [
    { ...BASE_EVENT, estimatedCostUsd: 0.0125, cacheWriteInputTokens: 14 },
    { ...BASE_EVENT, sessionId: 'session-2', estimatedCostUsd: null, cacheWriteInputTokens: 0 }
  ]
  const rustOpencode = await aggregateUsageEventsWithRust<
    (typeof opencodeEvents)[number],
    OpenCodeUsageMetric
  >('opencode', opencodeEvents, 'sessions', { nowMs: NOW_MS, locale: 'en-US' })
  expect(rustOpencode).toEqual(openCodeUsageAggregation.aggregate(opencodeEvents, 'sessions'))

  const museEvents = [BASE_EVENT]
  const rustMuse = await aggregateUsageEventsWithRust<typeof BASE_EVENT, MuseUsageMetric>(
    'muse',
    museEvents,
    'daily',
    { nowMs: NOW_MS, locale: 'en-US' }
  )
  expect(rustMuse).toEqual(museUsageAggregation.aggregate(museEvents, 'daily'))

  const empty = await aggregateUsageEventsWithRust<typeof BASE_EVENT, MuseUsageMetric>('muse', [])
  expect(empty).toEqual({ sessions: [], dailyAggregates: [] })
})
