import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { ClaudeUsageStore } from '../../../claude-usage/store'
import { CodexUsageStore } from '../../../codex-usage/store'
import { OpenCodeUsageStore } from '../../../opencode-usage/store'
import { MuseUsageStore } from '../../../muse-usage/store'
import { aggregateClaudeUsage } from '../../../claude-usage/usage-aggregation'
import { codexUsageAggregation } from '../../../codex-usage/codex-usage-aggregation'
import { openCodeUsageAggregation } from '../../../opencode-usage/opencode-usage-aggregation'
import { museUsageAggregation } from '../../../muse-usage/muse-usage-aggregation'
import { serializeClaudeUsageReport } from '../../../claude-usage/persisted-usage-report'
import { createTestUsageStoreHost } from '../../usage-store-host-test-fixture'
import { createUsageTimeWindow } from './usage-event-window'

const temporaryDirectories: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true }))
  )
})

it('keeps provider, model and hourly totals in the same minute-anchored half-open window', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-03T03:42:30.000Z'))
  const until = '2026-12-03T03:42:59.999Z'
  const window = createUsageTimeWindow(until)
  expect(window).toEqual({
    sinceTime: '2026-12-02T03:42:00.000Z',
    untilTime: '2026-12-03T03:42:00.000Z'
  })
  const timestamps = [
    '2026-12-02T03:41:59.999Z',
    '2026-12-02T11:42:00.000+08:00',
    '2026-12-02T04:42:00.000Z',
    '2026-12-03T03:42:00.000Z'
  ]
  const events = timestamps.map((timestamp, index) => ({
    sessionId: `session-${index}`,
    timestamp,
    day: timestamp.slice(0, 10),
    model: index === 2 ? 'unpriced-model' : 'gpt-5.4',
    projectKey: 'worktree:repo',
    projectLabel: 'Repo',
    repoId: 'repo',
    worktreeId: 'repo',
    inputTokens: [100, 10, 20, 200][index],
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
    totalTokens: [100, 10, 20, 200][index],
    hasInferredPricing: false,
    longContextInputTokens: 0,
    longContextCachedInputTokens: 0,
    longContextOutputTokens: 0,
    estimatedCostUsd: index === 2 ? null : 1,
    cacheWriteInputTokens: 0
  }))
  const claudeEvents = events.map((event) => ({
    ...event,
    model: event.model === 'gpt-5.4' ? 'claude-sonnet-4-6' : event.model,
    cwd: null,
    gitBranch: null,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheWrite1hTokens: 0
  }))
  const base = {
    schemaVersion: 8,
    worktreeFingerprint: null,
    processedFiles: [],
    scanState: {
      enabled: false,
      lastScanStartedAt: null,
      lastScanCompletedAt: null,
      lastScanError: null
    }
  }
  const path = await mkdtemp(join(tmpdir(), 'tavro-usage-window-'))
  temporaryDirectories.push(path)
  await Promise.all([
    writeFile(
      join(path, 'tavro-claude-usage.json'),
      serializeClaudeUsageReport({ ...base, ...(await aggregateClaudeUsage(claudeEvents)) })
    ),
    writeFile(
      join(path, 'tavro-codex-usage.json'),
      JSON.stringify({ ...base, ...codexUsageAggregation.aggregate(events) })
    ),
    writeFile(
      join(path, 'tavro-opencode-usage.json'),
      JSON.stringify({
        ...base,
        processedDatabases: [],
        ...openCodeUsageAggregation.aggregate(events)
      })
    ),
    writeFile(
      join(path, 'tavro-muse-usage.json'),
      JSON.stringify({ ...base, schemaVersion: 3, ...museUsageAggregation.aggregate(events) })
    )
  ])
  const host = createTestUsageStoreHost({ userDataPath: path })
  const stores = [
    new ClaudeUsageStore(host),
    new CodexUsageStore(host),
    new OpenCodeUsageStore(host),
    new MuseUsageStore(host)
  ]
  await Promise.all(stores.map((store) => store.whenLoaded()))
  // A moving system clock cannot change an explicitly selected snapshot window.
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-03T05:00:00.000Z'))
  for (const store of stores) {
    const snapshot = await store.getSnapshot('all', '24h', 1, until)
    expect(snapshot.window).toEqual(window)
    expect(snapshot.summary.inputTokens).toBe(30)
    expect(snapshot.summary.sessions).toBe(2)
    expect(snapshot.recentSessions).toHaveLength(1)
    expect(snapshot.hourly).toHaveLength(24)
    expect(snapshot.hourly?.slice(0, 3).map((point) => [point.hour, point.inputTokens])).toEqual([
      ['2026-12-02T03:42:00.000Z', 10],
      ['2026-12-02T04:42:00.000Z', 20],
      ['2026-12-02T05:42:00.000Z', 0]
    ])
    expect(snapshot.modelBreakdown).toHaveLength(2)
    expect(
      snapshot.modelBreakdown.map((row) =>
        row.daily?.reduce((sum, point) => sum + point.inputTokens, 0)
      )
    ).toEqual([20, 10])
    expect(
      snapshot.modelBreakdown.map((row) =>
        row.hourly?.reduce((sum, point) => sum + point.inputTokens, 0)
      )
    ).toEqual([20, 10])
    expect((await store.getSnapshot('all', 'all')).summary.inputTokens).toBe(330)
  }
  for (const store of [stores[0], stores[1]]) {
    const summary = (await store.getSnapshot('all', '24h', 1, until)).summary
    expect(summary).toMatchObject({ hasUnpricedModels: true })
    expect('costDetails' in summary && summary.costDetails?.categoryCostUsd.input).toBeGreaterThan(
      0
    )
  }
})
