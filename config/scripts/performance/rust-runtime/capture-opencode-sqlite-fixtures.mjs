import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { bundleOpenCode, digest, root } from './opencode-sqlite-bundle.mjs'

const nowMs = Date.parse('2026-12-08T00:00:00Z')
const time = nowMs - 3_600_000
process.env.TZ = 'UTC'
Date.now = () => nowMs
process.env.TAVRO_RUST_RUNTIME_PATH = join(
  root,
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)
const temporary = mkdtempSync(join(tmpdir(), 'tavro-opencode-capture-'))
const session = (name, totals = true, extras = true) =>
  `CREATE TABLE ${name} (id TEXT PRIMARY KEY, time_created INTEGER, time_updated INTEGER${extras ? ', project_id TEXT, directory TEXT, title TEXT, model TEXT' : ''}${totals ? ', cost REAL, tokens_input REAL, tokens_output REAL, tokens_reasoning REAL, tokens_cache_read REAL, tokens_cache_write REAL' : ''})`
const message = (name, type = false) =>
  `CREATE TABLE ${name} (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT${type ? ', type TEXT' : ''})`
const stmt = (sql, ...params) => ({ sql, params })
const sessionInsert = (table, id, input = 0, extras = {}) =>
  stmt(
    `INSERT INTO ${table} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    time - 1000,
    time,
    'project',
    extras.cwd ?? '/synthetic/repo',
    '',
    extras.model ?? '{"providerID":"provider","modelID":"session-model"}',
    extras.cost === undefined ? 1 : extras.cost,
    input,
    extras.output ?? 0,
    extras.reasoning ?? 0,
    extras.read ?? 0,
    extras.write ?? 0
  )
const payload = (input = 10, extras = {}) => ({
  role: 'assistant',
  tokens: { input, output: 2, reasoning: 1, cache: { read: 3, write: 4 } },
  time: { completed: time },
  cost: 0.1,
  modelID: 'message-model',
  ...extras
})
const insert = (table, id, sid, data, type) =>
  stmt(
    `INSERT INTO ${table} VALUES (?, ?, ?, ?, ?${type ? ', ?' : ''})`,
    id,
    sid,
    time,
    time,
    JSON.stringify(data),
    ...(type ? [type] : [])
  )
const schemas = [
  stmt(session('session')),
  stmt(session('session_v2')),
  stmt(message('session_message', true)),
  stmt(message('message'))
]
const migrated = [
  ...schemas,
  sessionInsert('session', 'complete', 50, { cost: null, read: 2 }),
  sessionInsert('session_v2', 'complete', 10, { cost: 0, output: 4, read: 1, write: 2 }),
  sessionInsert('session_v2', 'totals-only', 100),
  sessionInsert('session_v2', 'partial', 40),
  sessionInsert('session_v2', 'pending', 0, { cost: null }),
  sessionInsert('session', 'legacy-only', 5),
  insert(
    'session_message',
    'complete-new',
    'complete',
    payload(50, { tokens: { input: 50, output: 4, reasoning: 0, cache: { read: 2, write: 2 } } }),
    'assistant'
  ),
  insert('message', 'duplicate', 'complete', payload(999)),
  insert('session_message', 'partial', 'partial', payload(3), 'assistant'),
  insert('session_message', 'pending', 'pending', payload(7, { cost: null }), 'assistant'),
  insert('message', 'legacy-only', 'legacy-only', payload(5))
]
const edgePayloads = [
  payload(),
  payload(-1, { cost: -1, tokens: { input: -1, output: 0, total: 2 } }),
  payload(10, {
    cost: '2',
    tokens: JSON.stringify({
      input: 0.1,
      output: 0.2,
      cache: JSON.stringify({ read: 0.3, write: 0.4 })
    }),
    path: '{"cwd":"  C:\\\\synthetic\\\\repo  "}',
    modelID: null,
    model: '{"providerID":"x","id":"nested"}',
    time: '{"completed":1796601600.123}'
  }),
  payload(0, {
    tokens: { input: '30', total: 1 },
    cost: 0,
    modelID: ' \ufeff ',
    providerId: ' vendor ',
    modelId: ' fallback '
  }),
  payload(1, { time: { completed: 253402300800000 }, modelID: null, model: [] }),
  payload(1, { time: { completed: 8640000000000000 } }),
  payload(1, { time: { completed: -1, created: 0 } }),
  payload(1, { tokens: null }),
  payload(1, { tokens: [] }),
  null,
  payload(1, {
    time: { completed: 1796601600000.999 },
    tokens: { input: 1, reasoning: 10, total: 100 },
    cost: null
  })
]
const cases = [
  { name: 'migrated-totals-and-hourly-coverage', statements: migrated },
  {
    name: 'deferred-live-totals-stop-before-messages',
    statements: migrated,
    denied: ['complete', 'totals-only', 'partial', 'legacy-only']
  },
  {
    name: 'legacy-nested-records-and-numbers',
    statements: [
      stmt(session('session', false)),
      stmt(message('message')),
      stmt(
        'INSERT INTO session VALUES (?, ?, ?, ?, ?, ?, ?)',
        'legacy',
        time,
        time,
        null,
        '/synthetic/default',
        '',
        '{"providerID":"p","id":"session-fallback"}'
      ),
      ...edgePayloads.map((data, i) =>
        insert('message', `m-${i.toString().padStart(2, '0')}`, 'legacy', data)
      )
    ]
  },
  {
    name: 'v2-without-totals-keeps-legacy-columns',
    statements: [
      stmt(session('session')),
      stmt(session('session_v2', false)),
      sessionInsert('session', 'shared', 50, { read: 5 }),
      stmt(
        'INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?, ?)',
        'shared',
        time,
        time,
        null,
        '/synthetic/live',
        null,
        null
      )
    ]
  },
  {
    name: 'modern-invalid-row-still-owns-session',
    statements: [
      stmt(session('session', false, false)),
      stmt(message('session_message', true)),
      stmt(message('message')),
      stmt('INSERT INTO session VALUES (?, ?, ?)', 'invalid', time, time),
      stmt('INSERT INTO session VALUES (?, ?, ?)', 'valid', time, time),
      insert('session_message', 'invalid', 'invalid', payload(1, { tokens: null }), 'assistant'),
      insert('session_message', 'valid', 'valid', payload(1), 'assistant'),
      insert('message', 'must-not-count', 'invalid', payload(999))
    ]
  },
  {
    name: 'modern-without-type-falls-back-per-session',
    statements: [
      stmt(session('session_v2', false, false)),
      stmt(message('session_message')),
      stmt(message('message')),
      stmt('INSERT INTO session_v2 VALUES (?, ?, ?)', 'modern', time, time),
      stmt('INSERT INTO session_v2 VALUES (?, ?, ?)', 'legacy', time, time),
      insert('session_message', 'm', 'modern', payload(10)),
      insert('message', 'duplicate', 'modern', payload(999)),
      insert('message', 'l', 'legacy', payload(2))
    ]
  },
  {
    name: 'additional-daily-cost-grouping',
    statements: [
      stmt(session('session')),
      stmt(message('message')),
      ...['total', 'pending-a', 'pending-b'].map((id) =>
        sessionInsert('session', id, id === 'total' ? 1 : 0, {
          cost: id === 'total' ? 1e10 : 0,
          model: '{"modelID":"message-model"}'
        })
      ),
      ...Array.from({ length: 30 }, (_, i) =>
        insert(
          'message',
          `m${i.toString().padStart(2, '0')}`,
          i % 2 ? 'pending-a' : 'pending-b',
          payload(0.1, { cost: 0.01 })
        )
      )
    ]
  },
  { name: 'empty-unrelated-database', statements: [stmt('CREATE TABLE unrelated (id TEXT)')] }
]
try {
  const bundle = join(temporary, 'baseline.cjs')
  const sourceHashes = await bundleOpenCode(bundle, true)
  const { parseOpenCodeUsageDatabase } = await import(pathToFileURL(bundle).href)
  for (const [index, fixture] of cases.entries()) {
    const file = join(temporary, `${index}.db`)
    const db = new DatabaseSync(file)
    try {
      for (const statement of fixture.statements) {
        db.prepare(statement.sql).run(...statement.params)
      }
    } finally {
      db.close()
    }
    const result = await parseOpenCodeUsageDatabase(file, () => null, {
      claimSession: (id) => !fixture.denied?.includes(id)
    })
    const { path: _path, size: _size, mtimeMs: _mtimeMs, ...expected } = result
    fixture.expected = expected
  }
  const runtime = process.env.TAVRO_RUST_RUNTIME_PATH
  const output = join(
    root,
    'native/tavro-rust/crates/tavro-usage/tests/fixtures/opencode-sqlite.json'
  )
  writeFileSync(
    output,
    `${JSON.stringify({ nowMs, timezone: 'UTC', sourceHashes, runtimeSha256: digest(readFileSync(runtime)), cases }, null, 2)}\n`
  )
  process.stdout.write(`Captured ${cases.length} complete SQLite projections\n`)
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
