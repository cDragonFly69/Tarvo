import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { runProcessSync } from '@tavro/process-host'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import {
  buildCoreJsonlFixture,
  buildMultiProviderCorpus,
  buildSingleRolloutFixture
} from './usage-domain2-e2e-fixtures.mjs'

const root = resolve(process.cwd())
const args = process.argv.slice(2)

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

function digest(text) {
  return createHash('sha256').update(text).digest('hex')
}

function canonical(value) {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)])
    )
  }
  return value
}

function parseTimeStats(stderr) {
  const maxRssMatch = stderr.match(/(\d+)\s+maximum resident set size/)
  const footprintMatch = stderr.match(/(\d+)\s+peak memory footprint/)
  return {
    rustChildPeakRssBytes: maxRssMatch ? Number(maxRssMatch[1]) : null,
    rustChildFootprintBytes: footprintMatch ? Number(footprintMatch[1]) : null
  }
}

async function runWorkerSubprocess() {
  const mode = option('--worker-mode')
  const runtime = option('--runtime')
  process.env.TAVRO_RUST_RUNTIME_PATH = runtime
  process.env.TZ = 'UTC'

  if (mode === 'ipc-node-to-rust-10k') {
    const api = await import(pathToFileURL(option('--ipc-bundle')).href)
    const rolloutPath = option('--rollout')
    const wtPath = option('--wt')
    const resolveWorktree = await api.createUsageWorktreeResolver([
      { repoId: 'repo-1', worktreeId: 'wt-alpha', path: wtPath, displayName: 'alpha' }
    ])
    const start = performance.now()
    const parsed = await api.parseCodexUsageFile(rolloutPath, resolveWorktree)
    const elapsedMs = performance.now() - start
    const parentPeakRssBytes = process.resourceUsage().maxRSS * 1024
    process.stdout.write(
      JSON.stringify({
        elapsedMs,
        parentPeakRssBytes,
        outputSha256: digest(
          JSON.stringify(
            canonical({ sessions: parsed.sessions, dailyAggregates: parsed.dailyAggregates })
          )
        )
      })
    )
    return
  }

  // Full 5-provider scan-worker E2E modes: cold, warm, incremental
  const workerBundle = option('--worker-bundle')
  const clientBundle = option('--client-bundle')
  const fakeHome = option('--fake-home')
  const wtAlpha = option('--wt')
  const userData = join(fakeHome, 'tavro-user-data')
  const xdgData = join(fakeHome, '.local', 'share')
  const openCodeDb = join(xdgData, 'opencode', 'opencode.db')
  process.env.HOME = fakeHome
  process.env.XDG_DATA_HOME = xdgData
  process.env.XDG_CONFIG_HOME = join(fakeHome, '.config')
  process.env.TAVRO_USER_DATA_PATH = userData
  process.env.OPENCODE_DB = openCodeDb

  const api = await import(pathToFileURL(clientBundle).href)
  const workerEnv = { ...process.env }
  const client = new api.UsageScanWorkerClient({
    workerFactory: () =>
      api.spawnWorkerThread(workerBundle, { name: 'tavro-usage-bench', env: workerEnv })
  })
  const worktrees = [
    { repoId: 'repo-1', worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }
  ]
  const fp = api.getUsageWorktreeFingerprint(
    new Map([['repo-1', [{ worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }]]])
  )
  const cacheDir = option('--cache-dir')
  const ref = (name, schemaVersion) => ({
    path: join(cacheDir, `${name}-sources.json`),
    schemaVersion,
    worktreeFingerprint: fp
  })
  const scanAll = (prev = {}) =>
    Promise.all([
      api.scanClaudeUsageOnWorker(
        (body) => client.scan(body.providerId === 'claude' ? { ...body, profileDirs: [] } : body),
        worktrees,
        ref('claude', 7),
        prev.claude
      ),
      api.scanCodexUsageOnWorker(
        (body) => client.scan(body),
        worktrees,
        ref('codex', 8),
        prev.codex
      ),
      api.scanMuseUsageOnWorker((body) => client.scan(body), worktrees, ref('muse', 3), prev.muse),
      api.scanOpenCodeUsageOnWorker(
        (body) => client.scan(body),
        worktrees,
        ref('opencode', 5),
        prev.opencode
      ),
      client.antigravity(userData, [])
    ])
  const hashAll = ([claude, codex, muse, opencode, ag]) =>
    digest(
      JSON.stringify(
        canonical({
          claude: { sessions: claude.sessions, daily: claude.dailyAggregates },
          codex: { sessions: codex.sessions, daily: codex.dailyAggregates },
          muse: { sessions: muse.sessions, daily: muse.dailyAggregates },
          opencode: { sessions: opencode.sessions, daily: opencode.dailyAggregates },
          ag: ag.journalEntries
        })
      )
    )

  const keepAlive = setInterval(() => {}, 60_000)
  try {
    if (mode === 'e2e-worker-cold-5-providers') {
      const start = performance.now()
      const res = await scanAll()
      const elapsedMs = performance.now() - start
      process.stdout.write(
        JSON.stringify({
          elapsedMs,
          parentPeakRssBytes: process.resourceUsage().maxRSS * 1024,
          outputSha256: hashAll(res)
        })
      )
      return
    }
    if (mode === 'e2e-worker-warm-5-providers') {
      const [c0, x0, m0, o0] = await scanAll()
      const start = performance.now()
      const res = await scanAll({ claude: c0, codex: x0, muse: m0, opencode: o0 })
      const elapsedMs = performance.now() - start
      process.stdout.write(
        JSON.stringify({
          elapsedMs,
          parentPeakRssBytes: process.resourceUsage().maxRSS * 1024,
          outputSha256: hashAll(res)
        })
      )
      return
    }
    if (mode === 'e2e-worker-incremental-append') {
      const [c0, x0, m0, o0] = await scanAll()
      // Append 50 new events to 2 Claude + 2 Codex files (200 events total)
      const appendBase = Date.parse('2026-12-08T18:00:00.000Z')
      for (const idx of [0, 1]) {
        const cFile = join(fakeHome, '.claude', 'projects', 'scale', `claude-scale-${idx}.jsonl`)
        const cLines = []
        for (let t = 0; t < 50; t++) {
          cLines.push(
            JSON.stringify({
              type: 'assistant',
              sessionId: `claude-scale-${idx}`,
              cwd: wtAlpha,
              timestamp: new Date(appendBase + t * 1000).toISOString(),
              message: {
                id: `msg-inc-${idx}-${t}`,
                model: 'claude-sonnet-4-6',
                usage: {
                  input_tokens: 110,
                  output_tokens: 35,
                  cache_read_input_tokens: 10,
                  cache_creation_input_tokens: 5
                }
              }
            })
          )
        }
        appendFileSync(cFile, `${cLines.join('\n')}\n`, 'utf8')

        const xFile = join(
          fakeHome,
          '.codex',
          'sessions',
          '2026',
          '12',
          '08',
          `rollout-scale-${idx}.jsonl`
        )
        const xLines = []
        let totalIn = 40000
        let totalOut = 10000
        for (let t = 0; t < 50; t++) {
          totalIn += 160
          totalOut += 40
          xLines.push(
            JSON.stringify({
              type: 'event_msg',
              timestamp: new Date(appendBase + t * 1000).toISOString(),
              payload: {
                type: 'token_count',
                info: {
                  total_token_usage: {
                    input_tokens: totalIn,
                    cached_input_tokens: 0,
                    output_tokens: totalOut,
                    reasoning_output_tokens: 0,
                    total_tokens: totalIn + totalOut
                  }
                }
              }
            })
          )
        }
        appendFileSync(xFile, `${xLines.join('\n')}\n`, 'utf8')
      }
      const start = performance.now()
      const res = await scanAll({ claude: c0, codex: x0, muse: m0, opencode: o0 })
      const elapsedMs = performance.now() - start
      process.stdout.write(
        JSON.stringify({
          elapsedMs,
          parentPeakRssBytes: process.resourceUsage().maxRSS * 1024,
          outputSha256: hashAll(res)
        })
      )
    }
  } finally {
    await client.dispose()
    clearInterval(keepAlive)
  }
}

async function main() {
  if (args.includes('--worker-mode')) {
    await runWorkerSubprocess()
    return
  }

  const rounds = integer('--rounds', '8')
  const outputPath = resolve(option('--output', '/tmp/tavro-usage-domain2-e2e-benchmark.json'))
  const runtime = resolve(
    option('--runtime', join(root, 'native/tavro-rust/.build/darwin-arm64/tavro-rust'))
  )
  const workDir = realpathSync(mkdtempSync(join(tmpdir(), 'tavro-domain2-bench-')))

  try {
    const workerBundle = join(workDir, 'usage-scan-worker.cjs')
    const clientBundle = join(workDir, 'usage-client.cjs')
    const ipcBundle = join(workDir, 'usage-ipc.cjs')
    const clientEntry = join(workDir, 'client-entry.ts')
    const ipcEntry = join(workDir, 'ipc-entry.ts')

    writeFileSync(
      clientEntry,
      `export { UsageScanWorkerClient, scanClaudeUsageOnWorker, scanCodexUsageOnWorker, scanMuseUsageOnWorker, scanOpenCodeUsageOnWorker } from ${JSON.stringify(join(root, 'src/main/usage/scan-worker/usage-scan-worker-client.ts'))}
export { spawnWorkerThread } from ${JSON.stringify(join(root, 'src/main/worker-threads/worker-thread-spawn.ts'))}
export { getUsageWorktreeFingerprint } from ${JSON.stringify(join(root, 'src/main/usage/worktree-attribution/usage-worktree-refs.ts'))}
`
    )
    writeFileSync(
      ipcEntry,
      `export { parseCodexUsageFile } from ${JSON.stringify(join(root, 'src/main/codex-usage/codex-rollout-file-parse.ts'))}
export { createUsageWorktreeResolver } from ${JSON.stringify(join(root, 'src/main/usage/worktree-attribution/usage-worktree-resolver.ts'))}
`
    )

    await Promise.all([
      build({
        entryPoints: [join(root, 'src/main/usage/scan-worker/usage-scan-worker-entry.ts')],
        outfile: workerBundle,
        bundle: true,
        platform: 'node',
        format: 'cjs',
        logLevel: 'silent'
      }),
      build({
        entryPoints: [clientEntry],
        outfile: clientBundle,
        bundle: true,
        platform: 'node',
        format: 'cjs',
        logLevel: 'silent'
      }),
      build({
        entryPoints: [ipcEntry],
        outfile: ipcBundle,
        bundle: true,
        platform: 'node',
        format: 'cjs',
        logLevel: 'silent'
      })
    ])

    const wtAlpha = join(workDir, 'repo-alpha')
    mkdirSync(wtAlpha, { recursive: true })
    const coreJsonl = join(workDir, 'core-10k.jsonl')
    const ipcRollout = join(workDir, 'ipc-10k.jsonl')
    buildCoreJsonlFixture(coreJsonl, 10_000, 100)
    buildSingleRolloutFixture(ipcRollout, 10_000, wtAlpha)

    const scenarios = {}

    // 1. Core layer: direct tavro-rust invocation measured with /usr/bin/time -l
    const coreSamples = []
    for (let r = 0; r < rounds; r++) {
      const start = performance.now()
      const res = runProcessSync({
        program: '/usr/bin/time',
        args: [
          '-l',
          runtime,
          'usage',
          '--input',
          coreJsonl,
          '--provider',
          'codex',
          '--projection',
          'retained',
          '--now-ms',
          String(Date.parse('2026-12-09T00:00:00.000Z')),
          '--locale',
          'en-US'
        ],
        maxOutputBytes: 64 * 1024 * 1024
      })
      const elapsedMs = performance.now() - start
      assert.equal(res.code, 0, res.stderr)
      const timeStats = parseTimeStats(res.stderr)
      coreSamples.push({
        round: r + 1,
        elapsedMs,
        rustChildPeakRssBytes: timeStats.rustChildPeakRssBytes,
        rustChildFootprintBytes: timeStats.rustChildFootprintBytes,
        outputSha256: digest(res.stdout)
      })
    }
    scenarios['core-rust-codex-10k'] = {
      layer: 'core',
      description: 'Direct tavro-rust usage aggregation (10,000 events / 100 sessions)',
      summary: summarizeBenchmarkSamples(coreSamples.map((s) => s.elapsedMs)),
      rustChildPeakRssMiB: summarizeBenchmarkSamples(
        coreSamples.map((s) => (s.rustChildPeakRssBytes ?? 0) / (1024 * 1024))
      ),
      allHashesMatch: new Set(coreSamples.map((s) => s.outputSha256)).size === 1,
      outputSha256: coreSamples[0].outputSha256,
      samples: coreSamples
    }

    // 2. Cross-process IPC layer: Node -> tavro-rust stdin/stdout raw batch parsing
    const ipcSamples = []
    for (let r = 0; r < rounds; r++) {
      const res = runProcessSync({
        program: process.execPath,
        args: [
          resolve('config/scripts/performance/rust-runtime/usage-domain2-e2e-benchmark.mjs'),
          '--worker-mode',
          'ipc-node-to-rust-10k',
          '--runtime',
          runtime,
          '--ipc-bundle',
          ipcBundle,
          '--rollout',
          ipcRollout,
          '--wt',
          wtAlpha
        ],
        maxOutputBytes: 8 * 1024 * 1024
      })
      assert.equal(res.code, 0, res.stderr)
      const parsed = JSON.parse(res.stdout)
      ipcSamples.push({ round: r + 1, ...parsed })
    }
    scenarios['ipc-node-to-rust-10k'] = {
      layer: 'cross-process-ipc',
      description: 'Node parseCodexUsageFile -> tavro-rust raw-records pipe (10,000 events)',
      summary: summarizeBenchmarkSamples(ipcSamples.map((s) => s.elapsedMs)),
      parentPeakRssMiB: summarizeBenchmarkSamples(
        ipcSamples.map((s) => s.parentPeakRssBytes / (1024 * 1024))
      ),
      allHashesMatch: new Set(ipcSamples.map((s) => s.outputSha256)).size === 1,
      outputSha256: ipcSamples[0].outputSha256,
      samples: ipcSamples
    }

    // 3. Full scan-worker E2E layer: cold, warm, incremental across all 5 providers
    for (const mode of [
      'e2e-worker-cold-5-providers',
      'e2e-worker-warm-5-providers',
      'e2e-worker-incremental-append'
    ]) {
      const samples = []
      for (let r = 0; r < rounds; r++) {
        const roundHome = join(workDir, `${mode}-r${r}`)
        const cacheDir = join(workDir, `${mode}-cache-r${r}`)
        mkdirSync(roundHome, { recursive: true })
        mkdirSync(cacheDir, { recursive: true })
        buildMultiProviderCorpus(roundHome, wtAlpha)
        const res = runProcessSync({
          program: process.execPath,
          args: [
            resolve('config/scripts/performance/rust-runtime/usage-domain2-e2e-benchmark.mjs'),
            '--worker-mode',
            mode,
            '--runtime',
            runtime,
            '--worker-bundle',
            workerBundle,
            '--client-bundle',
            clientBundle,
            '--fake-home',
            roundHome,
            '--cache-dir',
            cacheDir,
            '--wt',
            wtAlpha
          ],
          maxOutputBytes: 8 * 1024 * 1024
        })
        assert.equal(res.code, 0, res.stderr)
        const parsed = JSON.parse(res.stdout)
        samples.push({ round: r + 1, ...parsed })
        rmSync(roundHome, { recursive: true, force: true })
        rmSync(cacheDir, { recursive: true, force: true })
      }
      scenarios[mode] = {
        layer: 'full-scan-worker-e2e',
        description: `Full 5-provider scan-worker E2E (${mode})`,
        summary: summarizeBenchmarkSamples(samples.map((s) => s.elapsedMs)),
        parentPeakRssMiB: summarizeBenchmarkSamples(
          samples.map((s) => s.parentPeakRssBytes / (1024 * 1024))
        ),
        allHashesMatch: new Set(samples.map((s) => s.outputSha256)).size === 1,
        outputSha256: samples[0].outputSha256,
        samples
      }
    }

    const coldHash = scenarios['e2e-worker-cold-5-providers'].outputSha256
    const warmHash = scenarios['e2e-worker-warm-5-providers'].outputSha256
    assert.equal(warmHash, coldHash, 'Warm cache hit output hash must match cold scan output hash')

    const report = {
      generatedAt: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      nodeVersion: process.version,
      cpuModel: cpus()[0]?.model ?? 'unknown',
      loadavg: loadavg(),
      rounds,
      runtimePath: runtime,
      runtimeSha256: digest(readFileSync(runtime)),
      coldMatchesWarmHash: coldHash === warmHash,
      scenarios
    }
    mkdirSync(dirname(outputPath), { recursive: true })
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    process.stdout.write(`Saved benchmark report to ${outputPath}\n`)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
