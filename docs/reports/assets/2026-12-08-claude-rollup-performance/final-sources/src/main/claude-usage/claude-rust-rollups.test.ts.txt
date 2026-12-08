import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { aggregateClaudeUsage, mergeClaudeUsageFiles } from './usage-aggregation'
import type { ClaudeUsageAttributedTurn } from './types'
import type { ClaudeRollups } from './rust-claude-rollups'

const fixture: {
  groups: { name: string; files: ClaudeRollups[]; expected: ClaudeRollups }[]
  queries: {
    projection: 'retained' | 'sessions' | 'daily'
    turns: ClaudeUsageAttributedTurn[]
    days?: string[]
    expected: ClaudeRollups
  }[]
} = JSON.parse(
  readFileSync(
    resolve('native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-rollups.json'),
    'utf8'
  )
)
afterEach(() => vi.restoreAllMocks())

it('preserves frozen cross-file totals, ordering, retained events and input ownership', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-08T00:00:00Z'))
  for (const item of fixture.groups) {
    const before = structuredClone(item.files)
    const result = await mergeClaudeUsageFiles(item.files)
    expect(result, item.name).toEqual(item.expected)
    expect(item.files).toEqual(before)
    for (const session of result.sessions) {
      if (session.usageEvents?.[0]) {
        session.usageEvents[0].inputTokens = -100
      }
      if (session.locationBreakdown[0]) {
        session.locationBreakdown[0].inputTokens = -100
      }
    }
    expect(item.files).toEqual(before)
  }
})

it('preserves frozen retained, session and hour-bucket aggregation including fractional TTL shares', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-08T00:00:00Z'))
  for (const item of fixture.queries) {
    const result = await aggregateClaudeUsage(
      item.turns,
      item.projection,
      item.days ? (turn) => item.days![item.turns.indexOf(turn)] : undefined
    )
    expect({ sessions: result.sessions, dailyAggregates: result.dailyAggregates }).toEqual(
      item.expected
    )
  }
})

it('fails the entire merge on token overflow and leaves source projections unchanged', async () => {
  const file = structuredClone(
    fixture.groups.find((group) => group.expected.sessions.length > 0)!.files[0]
  )
  file.sessions[0].totalInputTokens = Number.MAX_VALUE
  const before = structuredClone(file)
  await expect(mergeClaudeUsageFiles([file, file])).rejects.toThrow(/overflow/)
  expect(file).toEqual(before)
  const unsafeCount = structuredClone(file)
  unsafeCount.sessions[0].totalInputTokens = 1
  unsafeCount.sessions[0].turnCount = Number.MAX_SAFE_INTEGER
  await expect(mergeClaudeUsageFiles([unsafeCount, unsafeCount])).rejects.toThrow(/safe integer/)
})
