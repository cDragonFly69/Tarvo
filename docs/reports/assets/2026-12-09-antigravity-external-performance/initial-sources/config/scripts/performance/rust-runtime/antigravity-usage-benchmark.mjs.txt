import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { runProcessSync } from '@tavro/process-host'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { bundleAntigravity, canonical, digest, root } from './antigravity-usage-bundle.mjs'

const args = process.argv.slice(2)
const fallbackMs = Date.parse('2026-12-06T10:00:00Z')
const baseTsSec = Math.floor(Date.parse('2026-12-06T12:00:00Z') / 1000)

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

function encodeVarint(value) {
  let n = BigInt(value)
  const out = []
  while (n >= 0x80n) {
    out.push(Number((n & 0x7fn) | 0x80n))
    n >>= 7n
  }
  out.push(Number(n))
  return out
}

function fieldVarint(fieldNumber, value) {
  return Uint8Array.from([
    ...encodeVarint((BigInt(fieldNumber) << 3n) | 0n),
    ...encodeVarint(value)
  ])
}

function fieldBytes(fieldNumber, payload) {
  const header = encodeVarint((BigInt(fieldNumber) << 3n) | 2n)
  const length = encodeVarint(payload.length)
  const out = new Uint8Array(header.length + length.length + payload.length)
  out.set(header, 0)
  out.set(length, header.length)
  out.set(payload, header.length + length.length)
  return out
}

function encodeString(fieldNumber, value) {
  return fieldBytes(fieldNumber, new TextEncoder().encode(value))
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

function createExternalFixture(dir, dbCount, rowsPerDb, noiseBytes) {
  const convA = join(dir, 'convA')
  const convB = join(dir, 'convB')
  mkdirSync(convA, { recursive: true })
  mkdirSync(convB, { recursive: true })
  const noisePayload = noiseBytes > 0 ? new Uint8Array(noiseBytes).fill(0x61) : null
  const fallbackDate = new Date(fallbackMs)

  for (let d = 0; d < dbCount; d++) {
    const targetDir = d % 2 === 0 ? convA : convB
    const dbPath = join(targetDir, `session-${String(d).padStart(3, '0')}.db`)
    const db = new DatabaseSync(dbPath)
    try {
      db.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      db.exec('BEGIN')
      const insert = db.prepare('INSERT INTO steps VALUES (?, ?)')
      for (let i = 0; i < rowsPerDb; i++) {
        const tsMsg = fieldVarint(1, baseTsSec + i)
        const dedupeBucket = Math.floor(i / 5) * 5 === i ? `shared-${d % 4}-${i}` : `uniq-${d}-${i}`
        const usage = concatBytes(
          fieldVarint(1, i % 3 === 0 ? 1026 : i % 3 === 1 ? 1036 : 9999),
          fieldVarint(2, 100 + (i % 50)),
          fieldVarint(3, 30 + (i % 20)),
          fieldVarint(4, 10),
          fieldVarint(5, 40),
          fieldVarint(9, 8),
          encodeString(11, dedupeBucket)
        )
        const parts = [fieldBytes(8, tsMsg), fieldBytes(9, usage)]
        if (noisePayload) {
          parts.push(fieldBytes(99, noisePayload))
        }
        insert.run(i, concatBytes(...parts))
      }
      db.exec('COMMIT')
    } finally {
      db.close()
    }
    utimesSync(dbPath, fallbackDate, fallbackDate)
  }
  return [convA, convB]
}

function createJournalFixture(dbPath, sessions, turnsPerSession) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec(`
      CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT);
      CREATE TABLE journal_chat_state(session_id TEXT, epoch TEXT, last_sequence INTEGER);
      CREATE TABLE journal_items(session_id TEXT, item_id TEXT, revision INTEGER, kind TEXT, root INTEGER, payload_json TEXT);
    `)
    db.exec('BEGIN')
    const insertSession = db.prepare('INSERT INTO agent_session_records VALUES (?, ?)')
    const insertState = db.prepare('INSERT INTO journal_chat_state VALUES (?, ?, ?)')
    const insertItem = db.prepare('INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)')
    const completedAt = Date.parse('2026-12-07T12:00:00.000Z')
    for (let s = 0; s < sessions; s++) {
      const sid = `s-${String(s).padStart(4, '0')}`
      insertSession.run(sid, JSON.stringify({ provider: 'antigravity' }))
      insertState.run(sid, 'ep-1', turnsPerSession)
      for (let t = 0; t < turnsPerSession; t++) {
        const measured = t % 5 !== 0
        const payload = JSON.stringify({
          body: {
            kind: 'turn',
            state: measured ? 'completed' : 'interrupted',
            completedAt: completedAt + t * 1000,
            ...(measured
              ? {
                  tokenUsage: {
                    scope: 'turn',
                    model: t % 2 === 0 ? 'claude-opus-4-6' : 'gemini-3.1-pro',
                    tokens: {
                      inputTokens: 100 + t,
                      cacheReadInputTokens: 20,
                      cacheCreationInputTokens: 10,
                      outputTokens: 25
                    }
                  }
                }
              : {})
          }
        })
        insertItem.run(sid, `turn-${t}`, 1, 'turn', 1, payload)
      }
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

async function worker() {
  process.env.TAVRO_RUST_RUNTIME_PATH = option('--runtime')
  process.env.TZ = 'UTC'
  const mod = await import(pathToFileURL(option('--bundle')).href)
  const mode = option('--mode')
  const arm = option('--arm')
  const fixturePath = option('--fixture')
  const started = performance.now()
  let result
  if (mode === 'external') {
    const dirs = JSON.parse(fixturePath)
    const cache = mod.makeAntigravityUsageCache()
    result = await mod.readAntigravityUsage(dirs, 0, cache)
    result = {
      files: result.files.map((f) => ({
        root: f.root,
        path: f.path,
        records: f.records
      })),
      errors: result.errors
    }
  } else {
    const scanner = new mod.AntigravityJournalUsageScan()
    if (arm === 'baseline') {
      const db = new DatabaseSync(fixturePath, { readOnly: true })
      try {
        result = scanner.scan(db)
      } finally {
        db.close()
      }
    } else {
      result = await scanner.scan(fixturePath)
    }
  }
  const elapsedMs = performance.now() - started
  const parentPeakRssBytes = process.resourceUsage().maxRSS * 1024
  process.stdout.write(
    JSON.stringify({
      elapsedMs,
      parentPeakRssBytes,
      outputSha256: digest(JSON.stringify(canonical(result)))
    })
  )
}

async function compare() {
  const pairs = integer('--pairs', '8')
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
  const temporary = mkdtempSync(join(tmpdir(), 'tavro-antigravity-benchmark-'))
  const sourceHashes = {}
  const bundles = {}
  const runtimeSha256 = digest(readFileSync(runtime))
  const startedAt = new Date().toISOString()
  const loadStart = loadavg()
  const rows = []

  try {
    for (const arm of ['baseline', 'current']) {
      bundles[arm] = join(temporary, `${arm}.cjs`)
      sourceHashes[arm] = await bundleAntigravity(bundles[arm], arm === 'baseline')
    }

    const extCleanDirs = createExternalFixture(join(temporary, 'ext-clean'), 20, 500, 0)
    const extNoiseDirs = createExternalFixture(join(temporary, 'ext-noise'), 10, 500, 4096)
    const journalPath = join(temporary, 'journal.db')
    createJournalFixture(journalPath, 500, 20)

    const scenarios = [
      {
        name: 'external-10k-steps-20-dbs',
        mode: 'external',
        fixture: JSON.stringify(extCleanDirs)
      },
      {
        name: 'external-5k-steps-4kib-noise',
        mode: 'external',
        fixture: JSON.stringify(extNoiseDirs)
      },
      {
        name: 'journal-10k-turns-500-sessions',
        mode: 'journal',
        fixture: journalPath
      }
    ]

    for (const scenario of scenarios) {
      let expectedHash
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
              '--mode',
              scenario.mode,
              '--arm',
              arm,
              '--fixture',
              scenario.fixture
            ],
            cwd: root,
            env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
            timeoutMs: 60_000,
            maxOutputBytes: 4 * 1024 * 1024
          })
          assert.equal(result.timedOut, false, `worker timed out for ${scenario.name}/${arm}`)
          assert.equal(
            result.code,
            0,
            result.stderr || result.stdout || `worker failed for ${scenario.name}/${arm}`
          )
          assert.equal(result.outputTruncated, false)
          const sample = JSON.parse(result.stdout)
          if (expectedHash === undefined) {
            expectedHash = sample.outputSha256
          } else {
            assert.equal(
              sample.outputSha256,
              expectedHash,
              `output hash mismatch on ${scenario.name}/${arm} round ${round}`
            )
          }
          rows.push({
            scenario: scenario.name,
            round,
            arm,
            ...sample
          })
        }
      }
    }

    const summary = {}
    for (const scenario of scenarios) {
      const base = rows.filter((r) => r.scenario === scenario.name && r.arm === 'baseline')
      const curr = rows.filter((r) => r.scenario === scenario.name && r.arm === 'current')
      const baseMs = summarizeBenchmarkSamples(base.map((r) => r.elapsedMs))
      const currMs = summarizeBenchmarkSamples(curr.map((r) => r.elapsedMs))
      const baseRss = summarizeBenchmarkSamples(base.map((r) => r.parentPeakRssBytes))
      const currRss = summarizeBenchmarkSamples(curr.map((r) => r.parentPeakRssBytes))
      summary[scenario.name] = {
        baselineElapsedMs: baseMs,
        currentElapsedMs: currMs,
        medianDeltaPct: Number(
          (((currMs.medianMs - baseMs.medianMs) / baseMs.medianMs) * 100).toFixed(2)
        ),
        p95DeltaPct: Number((((currMs.p95Ms - baseMs.p95Ms) / baseMs.p95Ms) * 100).toFixed(2)),
        baselineParentRssBytes: baseRss,
        currentParentRssBytes: currRss,
        outputSha256: base[0].outputSha256,
        allHashesMatch: rows
          .filter((r) => r.scenario === scenario.name)
          .every((r) => r.outputSha256 === base[0].outputSha256)
      }
    }

    const report = {
      startedAt,
      finishedAt: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      nodeVersion: process.version,
      cpuCount: cpus().length,
      loadAvgStart: loadStart,
      loadAvgEnd: loadavg(),
      pairs,
      runtimeSha256,
      sourceHashes,
      summary,
      samples: rows
    }

    const outPath = option('--output', '')
    if (outPath) {
      mkdirSync(dirname(resolve(outPath)), { recursive: true })
      writeFileSync(resolve(outPath), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    }
    console.log(JSON.stringify(summary, null, 2))
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

await (args.includes('--worker') ? worker() : compare())
