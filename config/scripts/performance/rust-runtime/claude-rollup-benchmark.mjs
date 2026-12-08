import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir, cpus, loadavg } from 'node:os'
import { pathToFileURL } from 'node:url'
import { runProcessSync } from '@tavro/process-host'
import { bundleClaudeRollups, root, evidence, digest } from './claude-rollup-bundle.mjs'
import { canonical } from './opencode-sqlite-bundle.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'

const args = process.argv.slice(2)
const option = (key, fallback) => (args.includes(key) ? args[args.indexOf(key) + 1] : fallback)
const integer = (key, fallback) => {
  const value = Number(option(key, fallback))
  assert.ok(Number.isSafeInteger(value) && value > 0, `Invalid ${key}`)
  return value
}
const now = Date.parse('2026-12-08T00:00:00Z')

async function worker() {
  process.env.TZ = 'UTC'
  Date.now = () => now
  process.env.TAVRO_RUST_RUNTIME_PATH = option('--runtime')
  const api = await import(pathToFileURL(option('--bundle')).href)
  const { files, turns } = JSON.parse(readFileSync(option('--fixture'), 'utf8'))
  const scenario = option('--scenario')
  const current = option('--arm') === 'current'
  let result
  const start = performance.now()
  if (scenario.startsWith('merge')) {
    if (current) {
      result = await api.mergeClaudeUsageFiles(files)
    } else {
      const sessions = new Map()
      const daily = new Map()
      for (const file of files) {
        api.mergeClaudeSessions(sessions, file.sessions)
        api.mergeClaudeDailyAggregates(daily, file.dailyAggregates)
      }
      result = {
        sessions: api.finalizeClaudeSessions(sessions),
        dailyAggregates: [...daily.values()].sort((a, b) =>
          a.day === b.day
            ? a.projectLabel.localeCompare(b.projectLabel)
            : a.day.localeCompare(b.day)
        )
      }
    }
  } else {
    const hourFor = (turn) =>
      new Date(Math.floor(Date.parse(turn.timestamp) / 3600000) * 3600000).toISOString()
    if (current) {
      result = await api.aggregateClaudeUsage(turns, 'sessions', undefined, hourFor)
    } else {
      result = {
        ...api.aggregateClaudeUsage(turns, 'sessions'),
        hourlyAggregates: api.aggregateClaudeUsage(turns, 'daily', hourFor).dailyAggregates
      }
      // The old snapshot queried each model's hourly series separately.
      for (const model of new Set(turns.map((t) => t.model))) {
        api.aggregateClaudeUsage(
          turns.filter((t) => t.model === model),
          'daily',
          hourFor
        )
      }
    }
  }
  const elapsedMs = performance.now() - start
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
  const variedTokens = args.includes('--varied-tokens')
  const records = integer('--records', '100000'),
    sessions = integer('--sessions', '10000'),
    pairs = integer('--pairs', '8')
  const runtime = resolve(
    option('--runtime', join(root, 'native/tavro-rust/target/release/tavro-rust'))
  )
  const temporary = mkdtempSync(join(tmpdir(), 'tavro-claude-rollups-'))
  const sourceHashes = {},
    bundles = {},
    rows = []
  const runtimeSha256 = digest(readFileSync(runtime)),
    loadStart = loadavg(),
    startedAt = new Date().toISOString()
  const scenarios = ['merge-usage-only', 'merge-retained', 'report-window']
  const profileDirectory = option('--cpu-profile-dir')
  if (profileDirectory) {
    mkdirSync(profileDirectory, { recursive: true })
  }
  try {
    for (const arm of ['baseline', 'current']) {
      bundles[arm] = join(temporary, `${arm}.cjs`)
      sourceHashes[arm] = await bundleClaudeRollups(bundles[arm], arm === 'baseline')
    }
    const baseline = await import(pathToFileURL(bundles.baseline).href)
    process.env.TZ = 'UTC'
    Date.now = () => now
    const turns = Array.from({ length: records }, (_, i) => ({
      sessionId: `s${i % sessions}`,
      timestamp: new Date(now - 3600000 - (i % 24) * 3600000).toISOString(),
      model:
        i % 3 === 0 ? 'claude-sonnet-4-5' : i % 3 === 1 ? 'unknown-model' : 'claude-sonnet-4-6',
      cwd: null,
      gitBranch: null,
      dedupeKey: `m${i}`,
      inputTokens: variedTokens ? 100 + (i % 997) : 100,
      outputTokens: variedTokens ? 10 + (i % 113) : 10,
      cacheReadTokens: variedTokens ? i % 83 : 20,
      cacheWriteTokens: variedTokens ? i % 79 : 30,
      cacheWrite1hTokens: variedTokens ? i % 17 : 5,
      day: '2026-12-07',
      projectKey: `p${i % 5}`,
      projectLabel: `Project ${i % 5}`,
      repoId: null,
      worktreeId: null
    }))
    for (const scenario of scenarios) {
      const files = []
      const perFile = Math.ceil(records / 10)
      for (let i = 0; i < records; i += perFile) {
        files.push(
          baseline.aggregateClaudeUsage(
            turns.slice(i, i + perFile),
            scenario === 'merge-retained' ? 'retained' : 'sessions'
          )
        )
      }
      const fixture = join(temporary, `${scenario}.json`)
      writeFileSync(
        fixture,
        JSON.stringify({ files, turns: scenario === 'report-window' ? turns : [] })
      )
      let expected
      for (const [round, order] of buildCounterbalancedSchedule(
        pairs,
        'baseline',
        'current'
      ).entries()) {
        for (const arm of order) {
          const run = runProcessSync({
            program: process.execPath,
            args: [
              ...(profileDirectory && arm === 'current'
                ? [
                    '--cpu-prof',
                    `--cpu-prof-dir=${resolve(profileDirectory)}`,
                    `--cpu-prof-name=${scenario}-${round}.cpuprofile`
                  ]
                : []),
              import.meta.filename,
              '--worker',
              '--bundle',
              bundles[arm],
              '--runtime',
              runtime,
              '--fixture',
              fixture,
              '--scenario',
              scenario,
              '--arm',
              arm
            ],
            cwd: root,
            env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
            timeoutMs: 60000,
            maxOutputBytes: 1024 * 1024
          })
          assert.equal(run.timedOut, false)
          assert.equal(run.code, 0, run.stderr)
          const measured = JSON.parse(run.stdout)
          expected ??= measured.outputSha256
          assert.equal(measured.outputSha256, expected, `Complete ${scenario} output differs`)
          rows.push({ scenario, round, arm, ...measured })
        }
      }
    }
    const summary = scenarios.map((scenario) => ({
      scenario,
      ...Object.fromEntries(
        ['baseline', 'current'].map((arm) => [
          arm,
          Object.fromEntries(
            ['elapsedMs', 'parentPeakRssBytes'].map((key) => [
              key,
              summarizeBenchmarkSamples(
                rows.filter((r) => r.scenario === scenario && r.arm === arm).map((r) => r[key])
              )
            ])
          )
        ])
      )
    }))
    assert.equal(digest(readFileSync(runtime)), runtimeSha256)
    for (const [path, hash] of Object.entries(sourceHashes.current)) {
      assert.equal(digest(readFileSync(join(root, path))), hash, `Changed: ${path}`)
    }
    const output = resolve(option('--output', join(evidence, 'benchmark.json')))
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(
      output,
      `${JSON.stringify(
        {
          startedAt,
          finishedAt: new Date().toISOString(),
          command: [process.execPath, import.meta.filename, ...args],
          records,
          sessions,
          pairs,
          tokenDistribution: variedTokens ? 'varied per event' : 'fixed original baseline',
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          cpu: cpus()[0]?.model,
          loadStart,
          loadEnd: loadavg(),
          runtimeSha256,
          sourceHashes,
          summary,
          rows,
          measurement:
            'In-memory cross-file merge or complete report rollups, including child startup and pipe transfer; excludes input fixture loading, pricing, rendering, Rust child RSS and full application'
        },
        null,
        2
      )}\n`
    )
    console.log(JSON.stringify(summary, null, 2))
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}
await (args.includes('--worker') ? worker() : compare())
