import assert from 'node:assert/strict'
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync
} from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runProcessSync } from '@tavro/process-host'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { bundleClaude, digest, evidence, root } from './claude-projection-bundle.mjs'
import { canonical } from './opencode-sqlite-bundle.mjs'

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
  const parser = await import(pathToFileURL(option('--bundle')).href)
  const started = performance.now()
  const read = await parser.readClaudeUsageScanFile(option('--fixture'))
  const parsed = performance.now()
  const result = await parser.projectClaudeUsageScanFile(read, new Map(), () => true)
  const elapsedMs = performance.now() - started
  const parentPeakRssBytes = process.resourceUsage().maxRSS * 1024
  const count = integer('--records', '100000') / integer('--revisions', '1')
  assert.equal(result.ownedDedupeKeys.length, count)
  assert.equal(result.sessions.length, integer('--sessions', '10000'))
  assert.equal(
    result.sessions.reduce((sum, session) => sum + session.turnCount, 0),
    count
  )
  process.stdout.write(
    JSON.stringify({
      elapsedMs,
      parseMs: parsed - started,
      projectMs: elapsedMs - (parsed - started),
      parentPeakRssBytes,
      outputSha256: digest(
        JSON.stringify(
          canonical({
            read: {
              processedFile: read.processedFile,
              resumed: read.resumed,
              checkpoint: read.checkpoint,
              committedLineCount: read.committedLineCount
            },
            result
          })
        )
      )
    })
  )
}

function fixture(path, count, sessions, revisions, textBytes, retained, uniqueTimestamps) {
  const fd = openSync(path, 'wx')
  try {
    const timestamp = retained ? '2026-12-07T23:00:00.000Z' : '2025-01-01T00:00:00.000Z'
    for (let index = 0; index < count; index++) {
      const turn = index % (count / revisions)
      const revision = Math.floor(index / (count / revisions))
      const record = {
        type: 'assistant',
        sessionId: `s${turn % sessions}`,
        requestId: `r${turn}`,
        timestamp: uniqueTimestamps
          ? new Date(Date.parse(timestamp) + turn * 10).toISOString()
          : timestamp,
        message: {
          id: `m${turn}`,
          model: 'claude-sonnet-4-6',
          usage: {
            input_tokens: 100 + revision,
            output_tokens: 10 + revision,
            cache_read_input_tokens: revision,
            cache_creation_input_tokens: 20,
            cache_creation: { ephemeral_1h_input_tokens: 5 + revision }
          },
          ...(textBytes ? { content: [{ type: 'text', text: 'x'.repeat(textBytes) }] } : {})
        }
      }
      writeSync(fd, `${JSON.stringify(record)}\n`)
    }
  } finally {
    closeSync(fd)
  }
}

async function compare() {
  const count = integer('--records', '100000')
  const sessions = integer('--sessions', '10000')
  const pairs = integer('--pairs', '8')
  assert.equal(count % (sessions * 5), 0, 'records must be divisible by sessions * 5')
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
  const temporary = mkdtempSync(join(tmpdir(), 'tavro-claude-benchmark-'))
  const sourceHashes = {}
  const bundles = {}
  const runtimeSha256 = digest(readFileSync(runtime))
  const startedAt = new Date().toISOString()
  const loadStart = loadavg()
  const rows = []
  const scenarios = [
    ['usage-only', 1, 0, false],
    ['retained-10000-sessions', 1, 0, true],
    ['streamed-revisions', 5, 0, true],
    ['transcript-text', 1, integer('--text-bytes', '4096'), true],
    ['unique-timestamps', 1, 0, true, true]
  ]
  try {
    for (const arm of ['baseline', 'current']) {
      bundles[arm] = join(temporary, `${arm}.cjs`)
      sourceHashes[arm] = await bundleClaude(bundles[arm], arm === 'baseline')
    }
    for (const [scenario, revisions, bytes, retained, uniqueTimestamps] of scenarios) {
      const path = join(temporary, `${scenario}.jsonl`)
      fixture(path, count, sessions, revisions, bytes, retained, uniqueTimestamps)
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
              '--records',
              String(count),
              '--sessions',
              String(sessions),
              '--revisions',
              String(revisions)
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
        entry[arm] = Object.fromEntries(
          ['elapsedMs', 'parseMs', 'projectMs', 'parentPeakRssBytes'].map((key) => [
            key,
            summarizeBenchmarkSamples(samples.map((row) => row[key]))
          ])
        )
      }
      return entry
    })
    assert.equal(digest(readFileSync(runtime)), runtimeSha256, 'Runtime changed during benchmark')
    for (const [path, hash] of Object.entries(sourceHashes.current)) {
      assert.equal(digest(readFileSync(join(root, path))), hash, `Source changed: ${path}`)
    }
    const output = resolve(option('--output', join(evidence, 'benchmark.json')))
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(
      output,
      `${JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), command: [process.execPath, relative(root, import.meta.filename), ...args], count, sessions, pairs, measurement: 'Pinned JSONL read, raw parsing, in-file maxima, subprocess startup/output, host attribution, Rust projection, checkpoint/integrity; Node parent peak RSS before hashing', excluded: 'Rust child RSS, discovery, scan worker startup and Electron renderer; synthetic data only', node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model, loadStart, loadEnd: loadavg(), runtimeSha256, scriptSha256: digest(readFileSync(import.meta.filename)), sourceHashes, summary, rows }, null, 2)}\n`
    )
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\nSaved ${output}\n`)
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

await (args.includes('--worker') ? worker() : compare())
