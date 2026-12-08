import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { runProcessSync } from '@tavro/process-host'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { bundleOpenCode, canonical, digest, root } from './opencode-sqlite-bundle.mjs'

const args = process.argv.slice(2)
const nowMs = Date.parse('2026-12-08T00:00:00Z')
function option(name, fallback) {
  const index = args.indexOf(name)
  if (index === -1) {
    return fallback
  }
  assert.ok(args[index + 1], `Missing ${name}`)
  return args[index + 1]
}
function integer(name, fallback) {
  const value = Number(option(name, fallback))
  assert.ok(Number.isSafeInteger(value) && value > 0, `Invalid ${name}`)
  return value
}

async function worker() {
  process.env.TAVRO_RUST_RUNTIME_PATH = option('--runtime')
  process.env.TZ = 'UTC'
  Date.now = () => nowMs
  const { parseOpenCodeUsageDatabase } = await import(pathToFileURL(option('--bundle')).href)
  let claimed = 0
  const started = performance.now()
  const result = await parseOpenCodeUsageDatabase(option('--fixture'), () => null, {
    claimSession: () => {
      claimed++
      return true
    }
  })
  const elapsedMs = performance.now() - started
  const parentPeakRssBytes = process.resourceUsage().maxRSS * 1024
  const count = integer('--events', '100000')
  const sessions = integer('--sessions', '10000')
  assert.equal(result.sessions.length, sessions)
  assert.equal(claimed, sessions)
  assert.equal(
    result.sessions.reduce((sum, session) => sum + session.totalTokens, 0),
    count * 110
  )
  assert.equal(
    result.sessions.reduce((sum, session) => sum + (session.usageEvents?.length ?? 0), 0),
    count
  )
  process.stdout.write(
    JSON.stringify({
      elapsedMs,
      parentPeakRssBytes,
      outputSha256: digest(JSON.stringify(canonical(result)))
    })
  )
}

function fixture(path, count, sessions, totals, textBytes) {
  const db = new DatabaseSync(path)
  try {
    db.exec(
      `CREATE TABLE session_v2 (id TEXT PRIMARY KEY, time_created INTEGER, time_updated INTEGER, directory TEXT, model TEXT${totals ? ', cost REAL, tokens_input REAL, tokens_output REAL, tokens_reasoning REAL, tokens_cache_read REAL, tokens_cache_write REAL' : ''}); CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)`
    )
    db.exec('BEGIN')
    const insertSession = db.prepare(
      `INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?${totals ? ', ?, ?, ?, ?, ?, ?' : ''})`
    )
    const perSession = count / sessions
    const timestamp = nowMs - 3600000
    for (let index = 0; index < sessions; index++) {
      insertSession.run(
        `s${index.toString().padStart(6, '0')}`,
        timestamp,
        timestamp,
        'benchmark/workspace',
        '{"modelID":"benchmark-model"}',
        ...(totals
          ? [perSession * 0.01, perSession * 90, perSession * 10, 0, perSession * 8, perSession * 2]
          : [])
      )
    }
    const insert = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)')
    for (let index = 0; index < count; index++) {
      insert.run(
        `m${index.toString().padStart(8, '0')}`,
        `s${(index % sessions).toString().padStart(6, '0')}`,
        'assistant',
        timestamp,
        timestamp,
        JSON.stringify({
          modelID: 'benchmark-model',
          time: { completed: timestamp },
          cost: 0.01,
          tokens: { input: 90, output: 10, reasoning: 0, cache: { read: 8, write: 2 } },
          ...(textBytes ? { content: 'x'.repeat(textBytes) } : {})
        })
      )
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

async function compare() {
  const count = integer('--events', '100000')
  const sessions = integer('--sessions', '10000')
  const pairs = integer('--pairs', '8')
  assert.equal(count % sessions, 0, 'events must be divisible by sessions')
  const runtime = resolve(
    option(
      '--runtime',
      join(
        root,
        'native/tavro-rust/.build',
        `${process.platform}-${process.arch}`,
        process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
      )
    )
  )
  const temporary = mkdtempSync(join(tmpdir(), 'tavro-opencode-benchmark-'))
  const sourceHashes = {}
  const bundles = {}
  const runtimeSha256 = digest(readFileSync(runtime))
  const startedAt = new Date().toISOString()
  const loadStart = loadavg()
  const rows = []
  const scenarios = [
    ['messages-only', false, 0],
    ['totals-and-messages', true, 0],
    ['transcript-text', false, integer('--text-bytes', '4096')]
  ]
  try {
    for (const arm of ['baseline', 'current']) {
      bundles[arm] = join(temporary, `${arm}.cjs`)
      sourceHashes[arm] = await bundleOpenCode(bundles[arm], arm === 'baseline')
    }
    for (const [scenario, totals, bytes] of scenarios) {
      const path = join(temporary, `${scenario}.db`)
      fixture(path, count, sessions, totals, bytes)
      let expected
      for (const [round, order] of buildCounterbalancedSchedule(
        pairs,
        'baseline',
        'current'
      ).entries()) {
        for (const arm of order) {
          const result = runProcessSync({
            program: process.execPath,
            args: [
              import.meta.filename,
              '--worker',
              '--bundle',
              bundles[arm],
              '--runtime',
              runtime,
              '--fixture',
              path,
              '--events',
              String(count),
              '--sessions',
              String(sessions)
            ],
            cwd: root,
            env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
            timeoutMs: 60000,
            maxOutputBytes: 4 * 1024 * 1024
          })
          assert.equal(result.timedOut, false, 'Worker exceeded 60 seconds')
          assert.equal(result.code, 0, result.stderr || result.stdout)
          assert.equal(result.outputTruncated, false)
          const measured = JSON.parse(result.stdout)
          expected ??= measured.outputSha256
          assert.equal(measured.outputSha256, expected, `Complete ${scenario} projection differs`)
          rows.push({ scenario, round, arm, ...measured })
        }
      }
    }
    const summary = scenarios.map(([scenario]) => {
      const entry = { scenario }
      for (const arm of ['baseline', 'current']) {
        const samples = rows.filter((row) => row.scenario === scenario && row.arm === arm)
        const rss = summarizeBenchmarkSamples(samples.map((row) => row.parentPeakRssBytes))
        entry[arm] = {
          ...summarizeBenchmarkSamples(samples.map((row) => row.elapsedMs)),
          parentPeakRssBytes: { median: rss.medianMs, min: rss.minMs, max: rss.maxMs }
        }
      }
      return entry
    })
    assert.equal(digest(readFileSync(runtime)), runtimeSha256, 'Runtime changed during benchmark')
    for (const [path, hash] of Object.entries(sourceHashes.current)) {
      assert.equal(digest(readFileSync(join(root, path))), hash, `Source changed: ${path}`)
    }
    const output = resolve(
      option('--output', 'docs/reports/assets/2026-12-08-opencode-rust-sqlite/benchmark.json')
    )
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(
      output,
      `${JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), command: [process.execPath, relative(root, import.meta.filename), ...args], count, sessions, pairs, measurement: 'SQLite opening, schema queries, parsing, claims, attribution, aggregation and result decoding; Node parent peak RSS before hashing', excluded: 'Rust child RSS, directory discovery, worker startup and Electron renderer; synthetic data only', node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model, loadStart, loadEnd: loadavg(), runtimeSha256, scriptSha256: digest(readFileSync(import.meta.filename)), sourceHashes, summary, rows }, null, 2)}\n`
    )
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\nSaved ${output}\n`)
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

await (args.includes('--worker') ? worker() : compare())
