import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { runProcessSync } from '@tavro/process-host'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'
import { buildCounterbalancedSchedule } from '../measurement/counterbalanced-benchmark-schedule.mjs'
import { buildMultiProviderCorpus } from './usage-domain2-e2e-fixtures.mjs'
import {
  appendIncrementalEvents,
  canonical,
  digest,
  readNormalizedPersistedCaches,
  sampleProcessTreeRss,
  seedAntigravityExternalDbs,
  stripWallClockFromOverview,
  stripWallClockFromSnapshot
} from './usage-domain2-6-full-chain-fixtures.mjs'

const root = resolve(process.cwd())
const args = process.argv.slice(2)
const BASELINE_REF = 'a5430cad4806a9e501a24a45d9ac86838983745a'
const FIXED_NOW_MS = Date.parse('2026-12-09T02:00:00.000Z')
const PROVIDERS = ['claudeUsage', 'codexUsage', 'openCodeUsage', 'museUsage', 'antigravityUsage']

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

async function runWorkerSubprocess() {
  const scenario = option('--scenario')
  const runtime = option('--runtime')
  const serviceBundle = option('--service-bundle')
  const fakeHome = option('--fake-home')
  const wtAlpha = option('--wt')
  const userData = join(fakeHome, 'tavro-user-data')
  const xdgData = join(fakeHome, '.local', 'share')
  const openCodeDb = join(xdgData, 'opencode', 'opencode.db')

  process.env.HOME = fakeHome
  process.env.USERPROFILE = fakeHome
  process.env.XDG_DATA_HOME = xdgData
  process.env.XDG_CONFIG_HOME = join(fakeHome, '.config')
  process.env.TAVRO_USER_DATA_PATH = userData
  process.env.OPENCODE_DB = openCodeDb
  process.env.TAVRO_RUST_RUNTIME_PATH = runtime
  process.env.TZ = 'UTC'
  Date.now = () => FIXED_NOW_MS

  const api = await import(pathToFileURL(serviceBundle).href)
  const host = api.createTestUsageStoreHost({
    userDataPath: userData,
    catalog: {
      repoIds: ['repo-1'],
      worktreesByRepo: [
        ['repo-1', [{ worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }]]
      ]
    }
  })
  const service = api.createUsageService(host)

  const enableAll = () =>
    Promise.all(
      PROVIDERS.map((prefix) => service.invoke(`${prefix}:setEnabled`, { enabled: true }, false))
    )

  const runFullChainPass = async () => {
    const providerScanMs = {}
    let peakRustChildrenRssBytes = 0
    let peakCombinedTreeRssBytes = process.memoryUsage().rss
    let peakLiveChildCount = 0
    const rssSampler = setInterval(() => {
      const snap = sampleProcessTreeRss(process.pid)
      const parentRss = process.memoryUsage().rss
      if (snap.childrenRssBytes > peakRustChildrenRssBytes) {
        peakRustChildrenRssBytes = snap.childrenRssBytes
      }
      if (snap.children.length > peakLiveChildCount) {
        peakLiveChildCount = snap.children.length
      }
      if (parentRss + snap.childrenRssBytes > peakCombinedTreeRssBytes) {
        peakCombinedTreeRssBytes = parentRss + snap.childrenRssBytes
      }
    }, 30)
    const t0 = performance.now()
    try {
      await Promise.all(
        PROVIDERS.map(async (prefix) => {
          const p0 = performance.now()
          await service.invoke(`${prefix}:refresh`, { force: true }, false)
          providerScanMs[prefix] = Number((performance.now() - p0).toFixed(1))
        })
      )
    } finally {
      clearInterval(rssSampler)
    }
    const t1 = performance.now()
    const [claudeSnap, codexSnap, openCodeSnap, museSnap, agSnap] = await Promise.all(
      PROVIDERS.map((prefix) =>
        service.invoke(`${prefix}:getSnapshot`, { scope: 'all', range: '30d' }, false)
      )
    )
    const t2 = performance.now()
    const overview = api.buildUsageOverview(
      {
        claude: {
          scanState: claudeSnap.scanState,
          summary: claudeSnap.summary,
          daily: claudeSnap.daily
        },
        codex: {
          scanState: codexSnap.scanState,
          summary: codexSnap.summary,
          daily: codexSnap.daily
        },
        opencode: {
          scanState: openCodeSnap.scanState,
          summary: openCodeSnap.summary,
          daily: openCodeSnap.daily
        },
        muse: {
          scanState: museSnap.scanState,
          summary: museSnap.summary,
          daily: museSnap.daily
        },
        antigravity: {
          scanState: agSnap.scanState,
          summary: agSnap.summary,
          daily: agSnap.daily
        }
      },
      (key) => key
    )
    const models = api.buildUsageModelRows(
      {
        claude: claudeSnap.modelBreakdown,
        codex: codexSnap.modelBreakdown,
        antigravity: agSnap.modelBreakdown,
        opencode: openCodeSnap.modelBreakdown,
        muse: museSnap.modelBreakdown
      },
      'all',
      'tokens'
    )
    const hourly = api.mergeHourlyUsage(
      {
        claude: claudeSnap.hourly,
        codex: codexSnap.hourly,
        antigravity: agSnap.hourly,
        opencode: openCodeSnap.hourly,
        muse: museSnap.hourly
      },
      ['claude', 'codex', 'opencode', 'muse', 'antigravity']
    )
    const viewData = api.usageViewData(overview, models, overview.daily, hourly)
    const t3 = performance.now()

    return {
      scanMs: t1 - t0,
      providerScanMs,
      peakRustChildrenRssBytes,
      peakCombinedTreeRssBytes,
      peakLiveChildCount,
      ipcSnapshotMs: t2 - t1,
      uiViewModelMs: t3 - t2,
      totalE2eMs: t3 - t0,
      snapshots: {
        claude: stripWallClockFromSnapshot(claudeSnap),
        codex: stripWallClockFromSnapshot(codexSnap),
        opencode: stripWallClockFromSnapshot(openCodeSnap),
        muse: stripWallClockFromSnapshot(museSnap),
        antigravity: stripWallClockFromSnapshot(agSnap)
      },
      uiModel: { overview: stripWallClockFromOverview(overview), models, viewData }
    }
  }

  let measured
  let liveTree
  const keepAlive = setInterval(() => {}, 60_000)
  try {
    await service.ready
    await enableAll()
    if (scenario === 'full-chain-cold-5-providers') {
      measured = await runFullChainPass()
    } else if (scenario === 'full-chain-warm-5-providers') {
      await runFullChainPass()
      measured = await runFullChainPass()
    } else if (scenario === 'full-chain-incremental-append') {
      await runFullChainPass()
      appendIncrementalEvents(fakeHome, wtAlpha)
      measured = await runFullChainPass()
    } else {
      throw new Error(`Unknown scenario: ${scenario}`)
    }
    const parentCurrentRssBytes = process.memoryUsage().rss
    const parentPeakRssBytes = process.resourceUsage().maxRSS * 1024
    liveTree = {
      parentCurrentRssBytes,
      parentPeakRssBytes,
      ...sampleProcessTreeRss(process.pid)
    }
  } finally {
    try {
      await service.stop()
    } finally {
      clearInterval(keepAlive)
    }
  }

  const afterStopTree = sampleProcessTreeRss(process.pid)
  const persistedCaches = readNormalizedPersistedCaches(userData)
  const providerHashes = Object.fromEntries(
    Object.entries(measured.snapshots).map(([key, value]) => [
      key,
      digest(JSON.stringify(canonical(value)))
    ])
  )
  const cacheHashes = Object.fromEntries(
    Object.entries(persistedCaches).map(([key, value]) => [
      key,
      digest(JSON.stringify(canonical(value)))
    ])
  )

  process.stdout.write(
    JSON.stringify({
      scanMs: measured.scanMs,
      providerScanMs: measured.providerScanMs,
      ipcSnapshotMs: measured.ipcSnapshotMs,
      uiViewModelMs: measured.uiViewModelMs,
      totalE2eMs: measured.totalE2eMs,
      parentCurrentRssBytes: liveTree.parentCurrentRssBytes,
      parentPeakRssBytes: liveTree.parentPeakRssBytes,
      rustChildrenRssBytes: liveTree.childrenRssBytes,
      peakRustChildrenRssBytes: measured.peakRustChildrenRssBytes,
      peakLiveChildCount: measured.peakLiveChildCount,
      combinedTreeRssBytes: liveTree.parentCurrentRssBytes + liveTree.childrenRssBytes,
      peakCombinedTreeRssBytes: Math.max(
        measured.peakCombinedTreeRssBytes,
        liveTree.parentCurrentRssBytes + liveTree.childrenRssBytes
      ),
      liveChildCount: liveTree.children.length,
      liveChildren: liveTree.children.map((c) => ({ comm: c.comm, rssBytes: c.rssBytes })),
      orphanChildCount: afterStopTree.children.length,
      snapshotSha256: digest(JSON.stringify(canonical(measured.snapshots))),
      providerSnapshotHashes: providerHashes,
      uiViewModelSha256: digest(JSON.stringify(canonical(measured.uiModel))),
      sourceCacheSha256: digest(JSON.stringify(canonical(persistedCaches))),
      providerCacheHashes: cacheHashes,
      uiTotals: {
        totalTokens: measured.uiModel.viewData.totalTokens,
        sessions: measured.uiModel.viewData.sessions,
        costKnown: measured.uiModel.viewData.costKnown,
        hasPartialCost: measured.uiModel.overview.hasPartialCost,
        providerCountWithData: measured.uiModel.overview.dataProviderCount
      }
    })
  )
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

  const commonPlugins = [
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
      banner: { js: `Date.now = () => ${FIXED_NOW_MS};` },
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
      plugins: commonPlugins,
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
    uiViewModelMs: summarizeBenchmarkSamples(samples.map((s) => s.uiViewModelMs)),
    parentCurrentRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => s.parentCurrentRssBytes / (1024 * 1024))
    ),
    parentPeakRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => s.parentPeakRssBytes / (1024 * 1024))
    ),
    rustChildrenRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => s.rustChildrenRssBytes / (1024 * 1024))
    ),
    peakRustChildrenRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => (s.peakRustChildrenRssBytes ?? 0) / (1024 * 1024))
    ),
    maxPeakLiveChildCount: Math.max(...samples.map((s) => s.peakLiveChildCount ?? 0)),
    combinedTreeRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => s.combinedTreeRssBytes / (1024 * 1024))
    ),
    peakCombinedTreeRssMiB: summarizeBenchmarkSamples(
      samples.map((s) => (s.peakCombinedTreeRssBytes ?? s.combinedTreeRssBytes) / (1024 * 1024))
    ),
    maxOrphanChildCount: Math.max(...samples.map((s) => s.orphanChildCount)),
    allSnapshotHashesMatch: new Set(samples.map((s) => s.snapshotSha256)).size === 1,
    allUiHashesMatch: new Set(samples.map((s) => s.uiViewModelSha256)).size === 1,
    snapshotSha256: samples[0].snapshotSha256,
    providerSnapshotHashes: samples[0].providerSnapshotHashes,
    uiViewModelSha256: samples[0].uiViewModelSha256,
    sourceCacheSha256: samples[0].sourceCacheSha256,
    providerCacheHashes: samples[0].providerCacheHashes,
    uiTotals: samples[0].uiTotals,
    samples
  }
}

async function main() {
  if (args.includes('--worker-mode')) {
    await runWorkerSubprocess()
    return
  }

  const pairs = integer('--pairs', '6')
  const outputPath = resolve(
    option('--output', '/tmp/tavro-usage-domain2-6-full-chain-benchmark.json')
  )
  const runtime = resolve(
    option('--runtime', join(root, 'native/tavro-rust/.build/darwin-arm64/tavro-rust'))
  )
  const workDir = realpathSync(mkdtempSync(join(tmpdir(), 'tavro-domain2-6-bench-')))

  try {
    const baselineSrc = join(workDir, 'baseline-src')
    mkdirSync(baselineSrc, { recursive: true })
    const archiveRes = runProcessSync({
      program: '/bin/sh',
      args: [
        '-c',
        `git archive ${BASELINE_REF} src/main src/shared | tar -x -C ${JSON.stringify(baselineSrc)}`
      ],
      cwd: root,
      maxOutputBytes: 4 * 1024 * 1024
    })
    assert.equal(archiveRes.code, 0, `git archive failed: ${archiveRes.stderr}`)

    const nodeModulesRoot = join(root, 'node_modules')
    const [baselineBundles, currentBundles] = await Promise.all([
      buildArmBundles(baselineSrc, join(workDir, 'arm-baseline'), nodeModulesRoot),
      buildArmBundles(root, join(workDir, 'arm-current'), nodeModulesRoot)
    ])

    const wtAlpha = join(workDir, 'repo-alpha')
    mkdirSync(wtAlpha, { recursive: true })
    const scenarios = {}
    const loadStart = loadavg()
    const pctDelta = (oldVal, newVal) =>
      oldVal > 0 ? Number((((newVal - oldVal) / oldVal) * 100).toFixed(2)) : 0

    for (const scenario of [
      'full-chain-cold-5-providers',
      'full-chain-warm-5-providers',
      'full-chain-incremental-append'
    ]) {
      const schedule = buildCounterbalancedSchedule(pairs, 'baseline', 'current').flat()
      const baselineSamples = []
      const currentSamples = []

      for (const [stepIndex, arm] of schedule.entries()) {
        const roundHome = join(workDir, `${scenario}-${arm}-${stepIndex}`)
        mkdirSync(roundHome, { recursive: true })
        buildMultiProviderCorpus(roundHome, wtAlpha)
        seedAntigravityExternalDbs(roundHome, 0, 10, 50)

        const serviceBundle =
          arm === 'baseline' ? baselineBundles.serviceOut : currentBundles.serviceOut
        const res = runProcessSync({
          program: process.execPath,
          args: [
            resolve(
              'config/scripts/performance/rust-runtime/usage-domain2-6-full-chain-benchmark.mjs'
            ),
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
        assert.equal(res.code, 0, `${scenario}/${arm} failed: ${res.stderr}`)
        const parsed = JSON.parse(res.stdout)
        if (arm === 'baseline') {
          baselineSamples.push({ pair: Math.floor(stepIndex / 2) + 1, ...parsed })
        } else {
          currentSamples.push({ pair: Math.floor(stepIndex / 2) + 1, ...parsed })
        }
        rmSync(roundHome, { recursive: true, force: true })
      }

      const base = summarizeArm(baselineSamples)
      const curr = summarizeArm(currentSamples)
      scenarios[scenario] = {
        baseline: base,
        current: curr,
        parity: {
          snapshotHashesMatch: base.snapshotSha256 === curr.snapshotSha256,
          uiViewModelHashesMatch: base.uiViewModelSha256 === curr.uiViewModelSha256,
          sourceCacheHashesMatch: base.sourceCacheSha256 === curr.sourceCacheSha256,
          providerSnapshotParity: Object.fromEntries(
            Object.keys(curr.providerSnapshotHashes).map((k) => [
              k,
              base.providerSnapshotHashes[k] === curr.providerSnapshotHashes[k]
            ])
          ),
          providerCacheParity: Object.fromEntries(
            Object.keys(curr.providerCacheHashes).map((k) => [
              k,
              base.providerCacheHashes[k] === curr.providerCacheHashes[k]
            ])
          ),
          zeroOrphansAfterStop: base.maxOrphanChildCount === 0 && curr.maxOrphanChildCount === 0
        },
        deltaPct: {
          totalE2eMedianPct: pctDelta(base.totalE2eMs.medianMs, curr.totalE2eMs.medianMs),
          totalE2eP95Pct: pctDelta(base.totalE2eMs.p95Ms, curr.totalE2eMs.p95Ms),
          scanMedianPct: pctDelta(base.scanMs.medianMs, curr.scanMs.medianMs),
          ipcSnapshotMedianPct: pctDelta(base.ipcSnapshotMs.medianMs, curr.ipcSnapshotMs.medianMs),
          uiViewModelMedianPct: pctDelta(base.uiViewModelMs.medianMs, curr.uiViewModelMs.medianMs),
          combinedTreeRssMedianPct: pctDelta(
            base.combinedTreeRssMiB.medianMs,
            curr.combinedTreeRssMiB.medianMs
          ),
          peakCombinedTreeRssMedianPct: pctDelta(
            base.peakCombinedTreeRssMiB.medianMs,
            curr.peakCombinedTreeRssMiB.medianMs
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
      baselineRef: BASELINE_REF,
      runtimePath: runtime,
      runtimeSha256: digest(readFileSync(runtime)),
      scenarios
    }
    mkdirSync(dirname(outputPath), { recursive: true })
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    process.stdout.write(`Saved Domain 2.6 full-chain benchmark report to ${outputPath}\n`)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
