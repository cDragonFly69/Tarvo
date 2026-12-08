import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { bundleClaudeRollups, root } from './claude-rollup-bundle.mjs'

assert.ok(process.argv.includes('--capture'), 'Frozen expectations require explicit --capture')
process.env.TZ = 'UTC'
Date.now = () => Date.parse('2026-12-08T00:00:00Z')
const temporary = await mkdtemp(join(tmpdir(), 'tavro-claude-rollup-capture-'))
try {
  const bundle = join(temporary, 'baseline.cjs')
  await bundleClaudeRollups(bundle, true)
  const legacy = await import(pathToFileURL(bundle).href)
  const fixtures = JSON.parse(
    await readFile(
      join(root, 'native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-projection.json'),
      'utf8'
    )
  )
  const groups = fixtures.cases.map((item) => ({ name: item.name, files: item.expected }))
  groups.push({
    name: 'overlapping-files-stable-location-and-model',
    files: fixtures.cases.at(-1).expected
  })
  groups.push({ name: 'all-files-in-encounter-order', files: groups.flatMap((item) => item.files) })
  for (const group of groups) {
    const sessions = new Map()
    const daily = new Map()
    for (const file of group.files) {
      legacy.mergeClaudeSessions(sessions, file.sessions)
      legacy.mergeClaudeDailyAggregates(daily, file.dailyAggregates)
    }
    group.expected = {
      sessions: legacy.finalizeClaudeSessions(sessions),
      dailyAggregates: [...daily.values()].sort((a, b) =>
        a.day === b.day ? a.projectLabel.localeCompare(b.projectLabel) : a.day.localeCompare(b.day)
      )
    }
  }
  const turns = groups
    .at(-1)
    .files.flatMap((file) => file.sessions.flatMap((s) => s.usageEvents ?? []))
  const queries = ['retained', 'sessions', 'daily'].map((projection) => ({
    projection,
    turns,
    expected: legacy.aggregateClaudeUsage(turns, projection)
  }))
  const hourly = {
    projection: 'daily',
    turns,
    days: turns.map((turn) => `hour-${turns.indexOf(turn) % 3}`),
    expected: legacy.aggregateClaudeUsage(
      turns,
      'daily',
      (turn) => `hour-${turns.indexOf(turn) % 3}`
    )
  }
  queries.push(hourly)
  await writeFile(
    join(root, 'native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-rollups.json'),
    `${JSON.stringify(
      {
        description: 'Frozen 2.5b.1 Claude rollups; synthetic inputs; UTC; 2026-12-08T00:00:00Z',
        groups,
        queries
      },
      null,
      2
    )}\n`,
    { flag: 'wx' }
  )
  console.log(`Captured ${groups.length} merges and ${queries.length} queries`)
} finally {
  await rm(temporary, { recursive: true, force: true })
}
