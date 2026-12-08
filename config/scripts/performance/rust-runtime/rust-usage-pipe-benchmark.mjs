import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runProcessSync } from '@tavro/process-host'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const source = 'src/main/usage/rollups/rust-usage-aggregation.ts'
const argumentsList = process.argv.slice(2)
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const nowMs = Date.parse('2026-12-07T00:00:00.000Z')

function option(name, fallback) {
  const index = argumentsList.indexOf(name)
  if (index === -1) {
    return fallback
  }
  assert.ok(argumentsList[index + 1], `Missing ${name}`)
  return argumentsList[index + 1]
}

function countOption(name, fallback) {
  const value = Number(option(name, fallback))
  assert.ok(Number.isSafeInteger(value) && value > 0, `Invalid ${name}`)
  return value
}

function execute(program, args) {
  const result = runProcessSync({
    program,
    args,
    cwd: root,
    env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
    timeoutMs: 60_000,
    maxOutputBytes: 4 * 1024 * 1024
  })
  assert.equal(result.timedOut, false, `${program} timed out`)
  assert.equal(result.code, 0, result.stderr || result.stdout)
  assert.ok(!result.outputTruncated, 'Process output truncated')
  return result.stdout
}

async function worker() {
  const { aggregateUsageEventsWithRust } = await import(pathToFileURL(option('--bundle')).href)
  const count = countOption('--events', '100000')
  const sessions = countOption('--sessions', '100')
  function* events() {
    for (let index = 0; index < count; index++) {
      yield {
        sessionId: `session-${index % sessions}`,
        timestamp: '2026-12-06T12:00:00.000Z',
        day: '2026-12-06',
        model: `model-${index % 3}`,
        projectKey: `project-${index % 10}`,
        projectLabel: 'Synthetic project',
        repoId: null,
        worktreeId: null,
        inputTokens: 100,
        cachedInputTokens: 20,
        outputTokens: 10,
        reasoningOutputTokens: 2,
        totalTokens: 110
      }
    }
  }
  const started = performance.now()
  const result = await aggregateUsageEventsWithRust('muse', events(), option('--projection'), {
    executable: option('--runtime'),
    nowMs,
    locale: 'en-US'
  })
  const elapsedMs = performance.now() - started
  const parentPeakRssBytes = process.resourceUsage().maxRSS * 1024
  assert.equal(
    result.sessions.reduce((sum, session) => sum + session.eventCount, 0),
    count
  )
  assert.equal(
    result.sessions.reduce((sum, session) => sum + session.totalTokens, 0),
    count * 110
  )
  const json = JSON.stringify(result)
  process.stdout.write(
    JSON.stringify({
      elapsedMs,
      parentPeakRssBytes,
      outputBytes: Buffer.byteLength(json),
      outputSha256: digest(json)
    })
  )
}

async function compare() {
  const { build } = await import('esbuild')
  const count = countOption('--events', '100000')
  const pairs = countOption('--pairs', '8')
  const schedule = buildCounterbalancedSchedule(pairs, 'baseline', 'current')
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
  const runtimeHash = digest(readFileSync(runtime))
  const baselineRuntime = resolve(option('--baseline-runtime', runtime))
  const baselineRuntimeHash = digest(readFileSync(baselineRuntime))
  const compareRuntime = argumentsList.includes('--compare-runtime')
  const baselineRef = execute('git', [
    'rev-parse',
    '--verify',
    `${option('--baseline-ref', 'HEAD')}^{commit}`
  ]).trim()
  const currentSource = readFileSync(join(root, source), 'utf8')
  const baselineSource = compareRuntime
    ? currentSource
    : execute('git', ['show', `${baselineRef}:${source}`])
  const temporary = mkdtempSync(join(tmpdir(), 'tavro-rust-pipe-'))
  const rows = []
  const startedAt = new Date().toISOString()
  const loadStart = loadavg()
  const bundles = {}
  try {
    for (const arm of ['baseline', 'current']) {
      const outfile = join(temporary, `${arm}.cjs`)
      await build({
        entryPoints: [join(root, source)],
        outfile,
        bundle: true,
        platform: 'node',
        target: 'node24',
        format: 'cjs',
        external: ['electron'],
        logLevel: 'silent',
        plugins: [
          {
            name: 'pin-usage-bridge',
            setup(builder) {
              builder.onLoad({ filter: /rust-usage-aggregation\.ts$/ }, ({ path }) => ({
                contents: arm === 'baseline' ? baselineSource : currentSource,
                loader: 'ts',
                resolveDir: dirname(path)
              }))
            }
          }
        ]
      })
      bundles[arm] = outfile
    }
    for (const [projection, sessions] of [
      ['sessions', 100],
      ['retained', 100],
      ['sessions', 10000]
    ]) {
      let expectedHash
      for (const [round, order] of schedule.entries()) {
        for (const arm of order) {
          const measurement = JSON.parse(
            execute(process.execPath, [
              import.meta.filename,
              '--worker',
              '--bundle',
              bundles[arm],
              '--events',
              String(count),
              '--sessions',
              String(sessions),
              '--projection',
              projection,
              '--runtime',
              arm === 'baseline' ? baselineRuntime : runtime
            ])
          )
          expectedHash ??= measurement.outputSha256
          assert.equal(measurement.outputSha256, expectedHash, 'Full output differs across runs')
          rows.push({ arm, round, projection, sessions, ...measurement })
        }
      }
    }
    assert.equal(digest(readFileSync(runtime)), runtimeHash, 'Rust runtime changed while measuring')
    assert.equal(
      digest(readFileSync(baselineRuntime)),
      baselineRuntimeHash,
      'Baseline runtime changed while measuring'
    )
    assert.equal(
      readFileSync(join(root, source), 'utf8'),
      currentSource,
      'Source changed while measuring'
    )
    const summary = []
    for (const [projection, sessions] of [
      ['sessions', 100],
      ['retained', 100],
      ['sessions', 10000]
    ]) {
      const entry = { projection, sessions }
      for (const arm of ['baseline', 'current']) {
        const samples = rows.filter(
          (row) => row.projection === projection && row.sessions === sessions && row.arm === arm
        )
        const rss = samples.map((sample) => sample.parentPeakRssBytes).sort((a, b) => a - b)
        entry[arm] = {
          ...summarizeBenchmarkSamples(samples.map((sample) => sample.elapsedMs)),
          medianParentPeakRssBytes: (rss[rss.length / 2 - 1] + rss[rss.length / 2]) / 2
        }
      }
      summary.push(entry)
    }
    const report = {
      startedAt,
      finishedAt: new Date().toISOString(),
      events: count,
      pairs,
      baselineRef,
      compareRuntime,
      baselineRuntimeSha256: baselineRuntimeHash,
      command: [process.execPath, relative(root, import.meta.filename), ...argumentsList],
      measurement:
        'Node caller + pipe input + Rust aggregation + returned JSON decode; parent RSS before output hashing',
      excluded: 'Rust child RSS, raw provider scanning, desktop renderer and real accounts',
      fullOutputEquivalent: true,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpu: cpus()[0]?.model,
      loadStart,
      loadEnd: loadavg(),
      runtimeSha256: runtimeHash,
      sourceSha256: { baseline: digest(baselineSource), current: digest(currentSource) },
      scriptSha256: digest(readFileSync(import.meta.filename)),
      schedule,
      summary,
      rows
    }
    const output = resolve(
      option(
        '--output',
        'docs/reports/assets/2026-12-08-rust-runtime-streaming/pipe-benchmark.json'
      )
    )
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`)
    process.stdout.write(`${JSON.stringify({ output, summary }, null, 2)}\n`)
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

await (argumentsList.includes('--worker') ? worker() : compare())
