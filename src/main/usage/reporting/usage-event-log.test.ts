import { afterEach, expect, it, vi } from 'vitest'
import { projectUsageEventLog } from './usage-event-log'

afterEach(() => vi.useRealTimers())

it('keeps newest events, id ordering at equal times, and first-seen order for equal ids', () => {
  const now = Date.parse('2026-12-04T00:00:00Z')
  const timestamp = '2026-12-03T12:00:00Z'
  const sessions = [
    { sessionId: 'a', usageEvents: [{ timestamp, model: 'first a' }] },
    { sessionId: 'z', usageEvents: [{ timestamp, model: 'z' }] },
    { sessionId: 'a', usageEvents: [{ timestamp, model: 'second a' }] },
    { sessionId: '0', usageEvents: [{ timestamp: '2026-12-03T13:00:00Z', model: 'newest' }] },
    { sessionId: 'a', usageEvents: [{ timestamp, model: 'third a' }] },
    { sessionId: 'b', usageEvents: [{ timestamp, model: 'b' }] },
    { sessionId: 'old', usageEvents: [{ timestamp: '2026-12-03T11:00:00Z', model: 'older' }] }
  ]
  expect(projectUsageEventLog(sessions, 'codex', 'all', 3, now).map((row) => row.model)).toEqual([
    'newest',
    'first a',
    'second a'
  ])
  expect(projectUsageEventLog(sessions, 'codex', 'all', 6, now).map((row) => row.model)).toEqual([
    'newest',
    'first a',
    'second a',
    'third a',
    'b',
    'z'
  ])
})

it('preserves inclusive retention boundaries and normalized limits', () => {
  const now = Date.parse('2026-12-04T00:00:00Z')
  const sessions = [
    {
      sessionId: 's',
      usageEvents: [
        { timestamp: '2026-12-02T00:00:00Z', model: 'oldest retained' },
        { timestamp: '2026-12-01T23:59:59.999Z', model: 'expired' },
        { timestamp: '2026-12-04T00:00:00Z', model: 'now' },
        { timestamp: '2026-12-04T00:00:00.001Z', model: 'future' }
      ]
    }
  ]
  expect(
    projectUsageEventLog(sessions, 'codex', 'all', Infinity, now).map((row) => row.model)
  ).toEqual(['now', 'oldest retained'])
  expect(projectUsageEventLog(sessions, 'codex', 'all', 1.9, now).map((row) => row.model)).toEqual([
    'now'
  ])
  expect(projectUsageEventLog(sessions, 'codex', 'all', -1, now)).toEqual([])
  expect(projectUsageEventLog(sessions, 'codex', 'all', Number.NaN, now)).toEqual([])
})

it('projects retained scanner events without double-counting cached input or inventing missing prices', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-03T13:00:00Z'))
  const event = {
    sessionId: 's',
    timestamp: '2026-12-03T12:00:00Z',
    model: 'm',
    worktreeId: 'w',
    inputTokens: 100,
    cachedInputTokens: 40,
    outputTokens: 20,
    totalTokens: 120
  }
  const sessions = [
    {
      sessionId: 's',
      usageEvents: [event, { ...event, timestamp: '2026-12-03T11:00:00Z', worktreeId: null }]
    }
  ]
  const rows = projectUsageEventLog(sessions, 'codex', 'tavro')
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    inputTokens: 60,
    cachedInputTokens: 40,
    totalTokens: 120,
    cacheWriteTokens: null,
    costUsd: null
  })
  expect(projectUsageEventLog(sessions, 'codex', 'all', 1)).toHaveLength(1)
  expect(projectUsageEventLog(sessions, 'codex', 'all', 0)).toEqual([])
  const claude = projectUsageEventLog(
    [{ usageEvents: [{ ...event, inputTokens: 10, cacheReadTokens: 40, cacheWriteTokens: 5 }] }],
    'claude',
    'all'
  )
  expect(claude[0]).toMatchObject({
    inputTokens: 10,
    cachedInputTokens: 40,
    cacheWriteTokens: 5,
    outputTokens: 20,
    totalTokens: 75,
    costUsd: null
  })
  expect(
    projectUsageEventLog([{ usageEvents: [{ ...event, timestamp: 'bad' }] }], 'codex', 'all')
  ).toEqual([])
  for (const timestamp of ['2026-11-30T00:00:00Z', '2026-12-04T00:00:00Z']) {
    expect(
      projectUsageEventLog([{ usageEvents: [{ ...event, timestamp }] }], 'codex', 'all')
    ).toEqual([])
  }
})

it('projects explicit billing, source, and account labels for the billing breakdown', () => {
  const timestamp = new Date(Date.now() - 60_000).toISOString()
  const rows = projectUsageEventLog(
    [
      {
        sessionId: 'billing',
        usageEvents: [
          {
            timestamp,
            model: 'deepseek-chat',
            source: 'Kernex DeepSeek API',
            account: 'work@example.com',
            billing: 'api',
            inputTokens: 100,
            outputTokens: 20,
            totalTokens: 120
          }
        ]
      }
    ],
    'claude',
    'all'
  )
  expect(rows[0]).toMatchObject({
    source: 'Kernex DeepSeek API',
    account: 'work@example.com',
    billing: 'api'
  })
})
