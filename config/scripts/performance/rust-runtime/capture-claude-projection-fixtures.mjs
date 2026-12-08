import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, appendFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { bundleClaude, projectionCore, root } from './claude-projection-bundle.mjs'

assert.ok(process.argv.includes('--capture'), 'Frozen expectations require explicit --capture')
process.env.TZ = 'UTC'
process.env.TAVRO_RUST_RUNTIME_PATH ??= join(
  root,
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)
Date.now = () => Date.parse('2026-12-08T00:00:00Z')
const temporary = await mkdtemp(join(tmpdir(), 'tavro-claude-projection-capture-'))
try {
  const bundle = join(temporary, 'baseline.cjs')
  await bundleClaude(bundle, true)
  const parser = await import(pathToFileURL(bundle).href)
  const raw = JSON.parse(
    await readFile(
      join(root, 'native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-records.json'),
      'utf8'
    )
  )
  const cases = raw.cases.map((item) => ({
    name: item.name,
    segments: [item.lines.join('\r\n') + (item.partialTail ? '' : '\r\n')],
    worktrees: [],
    rejected: []
  }))
  const row = (id, input, overrides = {}) =>
    JSON.stringify({
      type: 'assistant',
      sessionId: 's1',
      timestamp: '2026-12-07T01:00:00Z',
      cwd: '/synthetic/é',
      message: {
        id,
        model: 'claude-sonnet-4-5',
        usage: {
          input_tokens: input,
          output_tokens: 0.1,
          cache_creation_input_tokens: 10,
          cache_creation: { ephemeral_1h_input_tokens: 5 }
        }
      },
      ...overrides
    })
  cases.push({
    name: 'resumed-corrections-and-stable-order',
    worktrees: [{ path: '/synthetic/é', repoId: 'r', worktreeId: 'w', displayName: '中文 é' }],
    rejected: ['msg:fork'],
    segments: [
      [
        JSON.stringify({ type: 'user', text: 'x'.repeat(20000) }),
        row('a', 199000),
        row('b', 1, { cwd: '/synthetic/z' }),
        row('c', 0.2, { sessionId: 's2', cwd: null }),
        row('invalid', 10, { timestamp: 'not-a-date' }),
        row('fork', 99),
        row(undefined, 0.3, { sessionId: 's3', timestamp: 'Dec 7 2026 04:00:00 GMT+0300' }),
        ''
      ].join('\n'),
      [
        row('a', 210000, { sessionId: 'wrong', cwd: '/wrong', timestamp: '2026-12-08T02:00:00Z' }),
        row('b', 4),
        row('invalid', 20),
        row('d', 0.1),
        row('e', 0.2),
        row('future', 0.3, { sessionId: 's2', timestamp: '2027-01-01T00:00:00Z' }),
        ''
      ].join('\n'),
      [
        row('a', 220000),
        row('f', 0.4, { cwd: '/synthetic/z' }),
        row('expired', 10, { timestamp: '2025-01-01T00:00:00Z' }),
        ''
      ].join('\n')
    ]
  })
  for (const fixture of cases) {
    const path = join(temporary, 'fallback.jsonl')
    await writeFile(path, '')
    const lookup = await parser.buildWorktreeLookup(fixture.worktrees)
    let previous
    fixture.expected = []
    for (const segment of fixture.segments) {
      await appendFile(path, segment)
      const read = await parser.readClaudeUsageScanFile(path, previous?.parseResumeState)
      previous = await parser.projectClaudeUsageScanFile(
        read,
        lookup,
        (key) => !fixture.rejected.includes(key),
        previous
      )
      fixture.expected.push(projectionCore(previous))
    }
  }
  const path = join(
    root,
    'native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-projection.json'
  )
  await writeFile(
    path,
    `${JSON.stringify(
      {
        description:
          'Frozen 2.5a production projections; synthetic input, UTC, 2026-12-08T00:00:00Z; captured before Rust projection edits.',
        cases
      },
      null,
      2
    )}\n`
  )
  console.log(
    `Saved ${cases.length} cases, ${cases.reduce((n, c) => n + c.expected.length, 0)} complete projections`
  )
} finally {
  await rm(temporary, { recursive: true, force: true })
}
