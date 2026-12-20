import assert from 'node:assert/strict'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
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
  let cacheState
  if (mode === 'external') {
    const dirs = JSON.parse(fixturePath)
    const cache = mod.makeAntigravityUsageCache()
    result = await mod.readAntigravityUsage(dirs, 0, cache)
    cacheState = cache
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
  const legacyResult = mode === 'external' ? { files: result.files, errors: result.errors } : result
  process.stdout.write(
    JSON.stringify({
      elapsedMs,
      parentPeakRssBytes,
      outputSha256: digest(JSON.stringify(canonical(legacyResult))),
      fullStateSha256: digest(JSON.stringify(completeState({ result, cache: cacheState })))
    })
  )
}

function completeState(value) {
  if (value instanceof Map) {
    return [...value.entries()]
      .sort(([left], [right]) => String(left).localeCompare(String(right)))
      .map(([key, entry]) => [key, completeState(entry)])
  }
  if (value instanceof Set) {
    return [...value].sort()
  }
  if (Array.isArray(value)) {
    return value.map(completeState)
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, completeState(value[key])])
    )
  }
  return value
}

function fileHashes(directory, prefix = '') {
  return Object.fromEntries(
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const key = join(prefix, entry.name)
      const path = join(directory, entry.name)
      return entry.isDirectory()
        ? Object.entries(fileHashes(path, key))
        : [[key, digest(readFileSync(path))]]
    })
  )
}

function exactStats(rows) {
  const values = rows.map((row) => row.elapsedMs).sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return {
    median: values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2,
    p95: values[Math.ceil(values.length * 0.95) - 1]
  }
}

async function compare() {
  const pairs = integer('--pairs', '8')
  const outPath = option('--output', '')
  if (outPath) {
    assert.equal(existsSync(outPath), false, 'Refusing to overwrite an existing benchmark')
    mkdirSync(dirname(resolve(outPath)), { recursive: true })
    writeFileSync(`${outPath}.samples.ndjson`, '', { flag: 'wx' })
  }
  const snapshotPath = option('--baseline-snapshot', '')
  const snapshot = snapshotPath ? JSON.parse(readFileSync(snapshotPath, 'utf8')) : null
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
  const runtimes = { baseline: snapshot?.runtime ?? runtime, current: runtime }
  if (snapshot) {
    assert.equal(digest(readFileSync(snapshot.runtime)), snapshot.runtimeSha256)
  }
  const startedAt = new Date().toISOString()
  const loadStart = loadavg()
  const rows = []
  const measurementSources = Object.fromEntries(
    [
      import.meta.filename,
      join(import.meta.dirname, 'antigravity-usage-bundle.mjs'),
      join(import.meta.dirname, '../measurement/benchmark-sample-summary.mjs'),
      join(import.meta.dirname, '../measurement/counterbalanced-benchmark-schedule.mjs'),
      ...(snapshotPath ? [resolve(snapshotPath)] : [])
    ].map((path) => [path, digest(readFileSync(path))])
  )
  const rustDirectory = 'native/tavro-rust/crates/tavro-usage/src'
  const rustSourceHashes = Object.fromEntries(
    Object.entries(fileHashes(join(root, rustDirectory)))
      .filter(([path]) => path.startsWith('antigravity'))
      .map(([path, hash]) => [join(rustDirectory, path), hash])
  )
  let fixtureHashes
  let bundleHashes

  try {
    for (const arm of ['baseline', 'current']) {
      bundles[arm] = join(temporary, `${arm}.cjs`)
      if (arm === 'baseline' && snapshot) {
        assert.equal(digest(readFileSync(snapshot.bundle)), snapshot.bundleSha256)
        copyFileSync(snapshot.bundle, bundles[arm])
        sourceHashes[arm] = snapshot.sourceHashes
      } else {
        sourceHashes[arm] = await bundleAntigravity(bundles[arm], arm === 'baseline')
      }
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
    ].filter((scenario) => !args.includes('--external-only') || scenario.mode === 'external')
    fixtureHashes = fileHashes(temporary)
    bundleHashes = Object.fromEntries(
      Object.entries(bundles).map(([arm, path]) => [arm, digest(readFileSync(path))])
    )

    for (const scenario of scenarios) {
      let expectedHash
      let expectedFullState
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
              runtimes[arm],
              '--mode',
              scenario.mode,
              '--arm',
              snapshot && arm === 'baseline' ? 'current' : arm,
              '--fixture',
              scenario.fixture
            ],
            cwd: root,
            env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
            timeoutMs: 60_000,
            maxOutputBytes: 4 * 1024 * 1024
          })
          if (result.timedOut || result.code !== 0 || result.outputTruncated) {
            if (outPath) {
              appendFileSync(
                `${outPath}.samples.ndjson`,
                `${JSON.stringify({
                  kind: 'workerFailure',
                  scenario: scenario.name,
                  round,
                  arm,
                  result
                })}\n`
              )
            }
          }
          assert.equal(result.timedOut, false, `worker timed out for ${scenario.name}/${arm}`)
          assert.equal(
            result.code,
            0,
            result.stderr || result.stdout || `worker failed for ${scenario.name}/${arm}`
          )
          assert.equal(result.outputTruncated, false)
          const sample = JSON.parse(result.stdout)
          const row = { scenario: scenario.name, round, arm, ...sample }
          rows.push(row)
          if (outPath) {
            appendFileSync(`${outPath}.samples.ndjson`, `${JSON.stringify(row)}\n`)
          }
          if (expectedHash === undefined) {
            expectedHash = sample.outputSha256
            expectedFullState = sample.fullStateSha256
          } else {
            assert.equal(
              sample.outputSha256,
              expectedHash,
              `output hash mismatch on ${scenario.name}/${arm} round ${round}`
            )
          }
          assert.equal(
            sample.fullStateSha256,
            expectedFullState,
            `complete result/cache state mismatch on ${scenario.name}/${arm} round ${round}`
          )
        }
      }
    }

    const summary = {}
    for (const scenario of scenarios) {
      const base = rows.filter((r) => r.scenario === scenario.name && r.arm === 'baseline')
      const curr = rows.filter((r) => r.scenario === scenario.name && r.arm === 'current')
      const baseMs = summarizeBenchmarkSamples(base.map((r) => r.elapsedMs))
      const currMs = summarizeBenchmarkSamples(curr.map((r) => r.elapsedMs))
      const baseRss = summarizeRss(base)
      const currRss = summarizeRss(curr)
      const baseExact = exactStats(base)
      const currExact = exactStats(curr)
      summary[scenario.name] = {
        baselineElapsedMs: baseMs,
        currentElapsedMs: currMs,
        medianDeltaPct: Number(
          (((currExact.median - baseExact.median) / baseExact.median) * 100).toFixed(2)
        ),
        p95DeltaPct: Number((((currExact.p95 - baseExact.p95) / baseExact.p95) * 100).toFixed(2)),
        baselineParentRssBytes: baseRss,
        currentParentRssBytes: currRss,
        outputSha256: base[0].outputSha256,
        fullStateSha256: base[0].fullStateSha256,
        allHashesMatch: rows
          .filter((r) => r.scenario === scenario.name)
          .every(
            (r) =>
              r.outputSha256 === base[0].outputSha256 &&
              r.fullStateSha256 === base[0].fullStateSha256
          )
      }
    }

    assert.equal(
      digest(readFileSync(runtime)),
      runtimeSha256,
      'Rust runtime changed during measurement'
    )
    if (snapshot) {
      assert.equal(digest(readFileSync(snapshot.runtime)), snapshot.runtimeSha256)
    }
    for (const [path, hash] of Object.entries({ ...sourceHashes.current, ...rustSourceHashes })) {
      assert.equal(digest(readFileSync(join(root, path))), hash, `Changed source: ${path}`)
    }
    for (const [path, hash] of Object.entries(measurementSources)) {
      assert.equal(digest(readFileSync(path)), hash, `Changed benchmark: ${path}`)
    }
    assert.deepEqual(
      fileHashes(temporary),
      fixtureHashes,
      'Fixture or bundle changed during measurement'
    )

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
      baselineSnapshot: snapshot,
      sourceHashes,
      rustSourceHashes,
      measurementSources,
      fixtureHashes,
      bundleHashes,
      stateScope:
        'Full reader result including existingDirs and all cache databases, candidates, models, resolved snapshot, signature and dirty state. Journal includes full scan result. Hashing runs after timing/RSS measurement.',
      summary,
      samples: rows
    }

    if (outPath) {
      writeFileSync(resolve(outPath), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' })
    }
    console.log(JSON.stringify(summary, null, 2))
  } catch (error) {
    if (outPath) {
      writeFileSync(
        `${outPath}.failed.json`,
        `${JSON.stringify(
          {
            startedAt,
            status: 'failed',
            error: String(error),
            runtimeSha256,
            sourceHashes,
            rustSourceHashes,
            measurementSources,
            fixtureHashes,
            bundleHashes,
            samples: rows
          },
          null,
          2
        )}\n`,
        { flag: 'wx' }
      )
    }
    throw error
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

function summarizeRss(rows) {
  const { samples, medianMs, p95Ms, minMs, maxMs } = summarizeBenchmarkSamples(
    rows.map((row) => row.parentPeakRssBytes)
  )
  return { samples, medianBytes: medianMs, p95Bytes: p95Ms, minBytes: minMs, maxBytes: maxMs }
}

await (args.includes('--worker') ? worker() : compare())
