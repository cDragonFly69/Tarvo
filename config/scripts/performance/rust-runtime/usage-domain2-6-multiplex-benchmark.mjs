import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import { runProcessSync } from '@tavro/process-host'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { buildMultiProviderCorpus } from './usage-domain2-e2e-fixtures.mjs'
import { seedAntigravityExternalDbs } from './usage-domain2-6-full-chain-fixtures.mjs'

const root = resolve(process.cwd())
const args = process.argv.slice(2)
const BEFORE_REF = 'f68282fa859207d8a42295577dabb9b5b5026319'
const PROVIDERS = ['claudeUsage', 'codexUsage', 'openCodeUsage', 'museUsage', 'antigravityUsage']
const SCENARIOS = [
  'full-chain-cold-5-providers',
  'full-chain-warm-5-providers',
  'full-chain-incremental-append'
]

function option(name, fallback) {
  const index = args.indexOf(name)
  return index === -1 ? fallback : args[index + 1]
}

function integer(name, fallback) {
  const raw = option(name, fallback)
  const value = Number(raw)
  assert.ok(Number.isSafeInteger(value) && value > 0, `Invalid ${name}`)
  return value
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function buildArmBundles(srcRoot, outDir, nodeModulesRoot) {
  mkdirSync(outDir, { recursive: true })
  const workerOut = join(outDir, 'usage-scan-worker-entry.js')
  const serviceOut = join(outDir, 'usage-service-bundle.cjs')
  const serviceEntry = join(outDir, 'service-entry.ts')
  writeFileSync(
    serviceEntry,
    `export { createUsageService } from ${JSON.stringify(join(srcRoot, 'src/main/backend/usage-service.ts'))}
export { createTestUsageStoreHost } from ${JSON.stringify(join(srcRoot, 'src/main/usage/usage-store-host-test-fixture.ts'))}
export { buildUsageOverview } from ${JSON.stringify(join(root, 'src/renderer/src/components/stats/usage-overview-model.ts'))}
export { buildUsageModelRows } from ${JSON.stringify(join(root, 'src/renderer/src/components/stats/usage-model-rows.ts'))}
export { usageViewData } from ${JSON.stringify(join(root, 'src/renderer/src/components/stats/t3-code/usage-view-data.ts'))}
export { mergeHourlyUsage } from ${JSON.stringify(join(root, 'src/renderer/src/components/stats/t3-code/usage-hourly-data.ts'))}
`
  )
  const rendererPlugins = [
    {
      name: 'bench-resolver',
      setup(builder) {
        builder.onResolve({ filter: /^@\/i18n\/i18n$/ }, () => ({
          path: 'i18n-stub',
          namespace: 'bench-stub'
        }))
        builder.onLoad({ filter: /.*/, namespace: 'bench-stub' }, () => ({
          contents: 'export const translate = (key) => key',
          loader: 'js'
        }))
        builder.onResolve({ filter: /^@\// }, (arg) => ({
          path: join(root, 'src/renderer/src', arg.path.slice(2))
        }))
      }
    }
  ]
  await Promise.all([
    build({
      entryPoints: [join(srcRoot, 'src/main/usage/scan-worker/usage-scan-worker-entry.ts')],
      outfile: workerOut,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      nodePaths: [nodeModulesRoot],
      external: ['electron', 'better-sqlite3', 'bun:sqlite'],
      banner: { js: `Date.now = () => ${Date.parse('2026-12-09T02:00:00.000Z')};` },
      logLevel: 'silent'
    }),
    build({
      entryPoints: [serviceEntry],
      outfile: serviceOut,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      nodePaths: [nodeModulesRoot],
      external: ['electron', 'better-sqlite3', 'bun:sqlite'],
      plugins: rendererPlugins,
      logLevel: 'silent'
    })
  ])
  return { workerOut, serviceOut }
}

function summarizeArm(samples) {
  return {
    totalE2eMs: summarizeBenchmarkSamples(samples.map((s) => s.totalE2eMs)),
    scanMs: summarizeBenchmarkSamples(samples.map((s) => s.scanMs)),
    providerScanMs: Object.fromEntries(
      PROVIDERS.map((key) => [
        key,
        summarizeBenchmarkSamples(samples.map((s) => s.providerScanMs?.[key] ?? 0))
      ])
    ),
    ipcSnapshotMs: summarizeBenchmarkSamples(samples.map((s) => s.ipcSnapshotMs)),
    parentCurrentRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => s.parentCurrentRssBytes / (1024 * 1024))
    ),
    rustChildrenRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => s.rustChildrenRssBytes / (1024 * 1024))
    ),
    peakRustChildrenRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => s.peakRustChildrenRssBytes / (1024 * 1024))
    ),
    maxPeakLiveChildCount: Math.max(...samples.map((s) => s.peakLiveChildCount ?? 0)),
    maxOrphanChildCount: Math.max(...samples.map((s) => s.orphanChildCount)),
    allSnapshotHashesMatch: new Set(samples.map((s) => s.snapshotSha256)).size === 1,
    allUiHashesMatch: new Set(samples.map((s) => s.uiViewModelSha256)).size === 1,
    snapshotSha256: samples[0].snapshotSha256,
    uiViewModelSha256: samples[0].uiViewModelSha256,
    sourceCacheSha256: samples[0].sourceCacheSha256,
    uiTotals: samples[0].uiTotals,
    samples
  }
}

async function main() {
  const pairs = integer('--pairs', '3')
  const beforeRef = option('--before-ref', BEFORE_REF)
  const outputPath = resolve(
    option('--output', '/tmp/tavro-usage-domain2-6-multiplex-benchmark.json')
  )
  const runtime = resolve(
    option('--runtime', join(root, 'native/tavro-rust/.build/darwin-arm64/tavro-rust'))
  )
  const workDir = realpathSync(mkdtempSync(join(tmpdir(), 'tavro-domain2-6-mux-bench-')))
  const loadStart = loadavg()
  try {
    const beforeSrc = join(workDir, 'before-src')
    mkdirSync(beforeSrc, { recursive: true })
    const archive = runProcessSync({
      program: '/bin/sh',
      args: [
        '-c',
        `git archive ${beforeRef} src/main src/shared | tar -x -C ${JSON.stringify(beforeSrc)}`
      ],
      cwd: root,
      maxOutputBytes: 8 * 1024 * 1024
    })
    assert.equal(archive.code, 0, `git archive failed: ${archive.stderr}`)
    const nodeModulesRoot = join(root, 'node_modules')
    const [beforeBundles, afterBundles] = await Promise.all([
      buildArmBundles(beforeSrc, join(workDir, 'arm-before'), nodeModulesRoot),
      buildArmBundles(root, join(workDir, 'arm-after'), nodeModulesRoot)
    ])
    const wtAlpha = join(workDir, 'repo-alpha')
    mkdirSync(wtAlpha, { recursive: true })
    const workerScript = join(
      root,
      'config/scripts/performance/rust-runtime/usage-domain2-6-full-chain-benchmark.mjs'
    )
    const pctDelta = (oldValue, newValue) =>
      oldValue > 0 ? Number((((newValue - oldValue) / oldValue) * 100).toFixed(2)) : 0
    const scenarios = {}

    for (const scenario of SCENARIOS) {
      const schedule = buildCounterbalancedSchedule(pairs, 'before', 'after').flat()
      const beforeSamples = []
      const afterSamples = []
      for (const [stepIndex, arm] of schedule.entries()) {
        const roundHome = join(workDir, `${scenario}-${arm}-${stepIndex}`)
        mkdirSync(roundHome, { recursive: true })
        buildMultiProviderCorpus(roundHome, wtAlpha)
        seedAntigravityExternalDbs(roundHome, 0, 10, 50)
        const serviceBundle = arm === 'before' ? beforeBundles.serviceOut : afterBundles.serviceOut
        const result = runProcessSync({
          program: process.execPath,
          args: [
            workerScript,
            '--worker-mode',
            '--scenario',
            scenario,
            '--runtime',
            runtime,
            '--service-bundle',
            serviceBundle,
            '--fake-home',
            roundHome,
            '--wt',
            wtAlpha
          ],
          maxOutputBytes: 8 * 1024 * 1024
        })
        assert.equal(result.code, 0, `${scenario}/${arm} failed: ${result.stderr}`)
        const sample = { pair: Math.floor(stepIndex / 2) + 1, ...JSON.parse(result.stdout) }
        if (arm === 'before') {
          beforeSamples.push(sample)
        } else {
          afterSamples.push(sample)
        }
        rmSync(roundHome, { recursive: true, force: true })
      }
      const before = summarizeArm(beforeSamples)
      const after = summarizeArm(afterSamples)
      scenarios[scenario] = {
        before,
        after,
        parity: {
          snapshotHashesMatch: before.snapshotSha256 === after.snapshotSha256,
          uiViewModelHashesMatch: before.uiViewModelSha256 === after.uiViewModelSha256,
          sourceCacheHashesMatch: before.sourceCacheSha256 === after.sourceCacheSha256,
          totalsMatch: JSON.stringify(before.uiTotals) === JSON.stringify(after.uiTotals),
          zeroOrphansAfterStop: before.maxOrphanChildCount === 0 && after.maxOrphanChildCount === 0
        },
        deltaPct: {
          totalE2eMedianPct: pctDelta(before.totalE2eMs.medianMs, after.totalE2eMs.medianMs),
          totalE2eP95Pct: pctDelta(before.totalE2eMs.p95Ms, after.totalE2eMs.p95Ms),
          scanMedianPct: pctDelta(before.scanMs.medianMs, after.scanMs.medianMs),
          scanP95Pct: pctDelta(before.scanMs.p95Ms, after.scanMs.p95Ms),
          rustChildrenRssMedianPct: pctDelta(
            before.rustChildrenRssMiB.medianMs,
            after.rustChildrenRssMiB.medianMs
          ),
          peakRustChildrenRssMedianPct: pctDelta(
            before.peakRustChildrenRssMiB.medianMs,
            after.peakRustChildrenRssMiB.medianMs
          )
        }
      }
    }

    const report = {
      generatedAt: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      nodeVersion: process.version,
      cpuModel: cpus()[0]?.model ?? 'unknown',
      cpuCores: cpus().length,
      loadavgStart: loadStart,
      loadavgEnd: loadavg(),
      pairs,
      beforeRef,
      runtimePath: runtime,
      runtimeSha256: digest(readFileSync(runtime)),
      scenarios
    }
    mkdirSync(dirname(outputPath), { recursive: true })
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    process.stdout.write(`Saved Domain 2.6 multiplex benchmark report to ${outputPath}\n`)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
