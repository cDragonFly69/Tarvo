import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createBenchmarkDatabase } from './main-cold-start-fixture.ts'
import { verifySpawnCounts } from './perf2-p1-async-session-recovery-benchmark-verify.ts'

const root = resolve(import.meta.dirname, '../../../..')
const binary = join(
  root,
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)
const childPath = join(import.meta.dirname, 'perf2-p1-async-session-recovery-child.ts')
const tsx = join(root, 'node_modules/.bin/tsx')
const outIndex = process.argv.indexOf('--out')
const outPath =
  outIndex !== -1 && process.argv[outIndex + 1]
    ? resolve(process.argv[outIndex + 1]!)
    : join(
        root,
        'docs/reports/assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json'
      )

const COLD_SAMPLES = 20

type ChildOptions = {
  arm: string
  dbPath: string
  reps: number
  warmup: number
  concurrency: number
}

function percentile(sorted: number[], fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[index] ?? 0
}

function summarize(samples: number[]): { median: number; p95: number; min: number; mean: number } {
  const sorted = [...samples].sort((left, right) => left - right)
  return {
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    min: sorted[0] ?? 0,
    mean: samples.reduce((total, value) => total + value, 0) / Math.max(1, samples.length)
  }
}

function runChild(options: ChildOptions): Record<string, unknown> {
  const result = spawnSync(
    tsx,
    [
      '--conditions=tavro-source',
      childPath,
      '--arm',
      options.arm,
      '--db',
      options.dbPath,
      '--reps',
      String(options.reps),
      '--warmup',
      String(options.warmup),
      '--concurrency',
      String(options.concurrency)
    ],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 240_000,
      env: { ...process.env, TAVRO_RUST_RUNTIME_PATH: binary }
    }
  )
  if (result.status !== 0) {
    throw new Error(
      `benchmark arm ${options.arm} failed (${String(result.status)}): ${result.stderr}`
    )
  }
  const lines = result.stdout
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('{'))
  const last = lines.at(-1)
  if (!last) {
    throw new Error(`benchmark arm ${options.arm} emitted no JSON: ${result.stdout}`)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: child emits one JSON result object.
  return JSON.parse(last) as Record<string, unknown>
}

async function measureCold(args: {
  workRoot: string
  baseDbPath: string
  key: string
  arm: string
  concurrency: number
}): Promise<Record<string, unknown>> {
  const { workRoot, baseDbPath, key, arm, concurrency } = args
  const dbPath = join(workRoot, `cold-${key}.db`)
  copyFileSync(baseDbPath, dbPath)
  const samples: number[] = []
  let spawnsPerOperation = 0
  let spawnsInMeasured = 0
  let resultCount = 0
  let first: Record<string, unknown> | undefined
  for (let index = 0; index < COLD_SAMPLES; index += 1) {
    const sample = runChild({
      arm,
      dbPath,
      reps: 1,
      warmup: 0,
      concurrency
    })
    first ??= sample
    samples.push(Number((sample.samplesMs as number[])[0] ?? 0))
    spawnsPerOperation = Number(sample.processSpawnsPerOperation ?? 0)
    spawnsInMeasured += Number(sample.processSpawnsInMeasured ?? 0)
    resultCount = Number(sample.resultCount ?? 0)
  }
  return {
    arm,
    measurement: 'cold',
    warmup: 0,
    freshProcessPerSample: true,
    concurrency,
    samples: samples.length,
    ms: summarize(samples),
    samplesMs: samples.map((value) => Number(value.toFixed(3))),
    resultCount,
    processSpawnsPerOperation: spawnsPerOperation,
    processSpawnsInMeasured: spawnsInMeasured,
    residentProcessSpawnsTotal: Number(first?.residentProcessSpawnsTotal ?? 0),
    diagnostics: {
      coalescedTrailingRuns: first?.coalescedTrailingRuns ?? null,
      spawnsPerChannelRefresh: first?.spawnsPerChannelRefresh ?? null
    }
  }
}

function measureHot(args: {
  workRoot: string
  baseDbPath: string
  key: string
  arm: string
  concurrency: number
  reps: number
  warmup: number
}): Record<string, unknown> {
  const { workRoot, baseDbPath, key, arm, concurrency, reps, warmup } = args
  const dbPath = join(workRoot, `hot-${key}.db`)
  copyFileSync(baseDbPath, dbPath)
  const result = runChild({ arm, dbPath, reps, warmup, concurrency })
  return { ...result, measurement: 'hot' }
}

async function main(): Promise<void> {
  const binaryHash = createHash('sha256').update(readFileSync(binary)).digest('hex')
  const workRoot = mkdtempSync(join(tmpdir(), 'tavro-perf2-p1-session-bench-'))
  try {
    const fixture = createBenchmarkDatabase(workRoot)
    const coldSpecs: { key: string; arm: string; concurrency: number }[] = [
      { key: 'baselineSyncSingle', arm: 'baseline-sync-single', concurrency: 1 },
      { key: 'residentAsyncSingle', arm: 'resident-first-load', concurrency: 1 },
      { key: 'baselineSyncSixSubscribe', arm: 'baseline-sync-multi', concurrency: 6 },
      { key: 'residentAsyncSixSubscribe', arm: 'resident-first-load', concurrency: 6 },
      { key: 'baselineSyncEightSubscribe', arm: 'baseline-sync-multi', concurrency: 8 },
      { key: 'residentAsyncEightSubscribe', arm: 'resident-first-load', concurrency: 8 }
    ]
    const cold: Record<string, Record<string, unknown>> = {}
    for (const spec of coldSpecs) {
      cold[spec.key] = await measureCold({
        workRoot,
        baseDbPath: fixture.dbPath,
        key: spec.key,
        arm: spec.arm,
        concurrency: spec.concurrency
      })
    }
    const hotSpecs: {
      key: string
      arm: string
      concurrency: number
      reps: number
      warmup: number
    }[] = [
      {
        key: 'baselineSyncSingle',
        arm: 'baseline-sync-single',
        concurrency: 1,
        reps: 20,
        warmup: 2
      },
      {
        key: 'residentFullWarmProcess',
        arm: 'resident-first-load',
        concurrency: 1,
        reps: 20,
        warmup: 2
      },
      {
        key: 'residentIncremental',
        arm: 'resident-incremental',
        concurrency: 1,
        reps: 30,
        warmup: 2
      },
      {
        key: 'residentIncrementalNoop',
        arm: 'resident-incremental-noop',
        concurrency: 1,
        reps: 30,
        warmup: 2
      },
      {
        key: 'baselineSyncSixSubscribe',
        arm: 'baseline-sync-multi',
        concurrency: 6,
        reps: 20,
        warmup: 2
      },
      { key: 'residentSixSubscribe', arm: 'resident-multi', concurrency: 6, reps: 20, warmup: 2 },
      {
        key: 'baselineSyncEightSubscribe',
        arm: 'baseline-sync-multi',
        concurrency: 8,
        reps: 20,
        warmup: 2
      },
      { key: 'residentEightSubscribe', arm: 'resident-multi', concurrency: 8, reps: 20, warmup: 2 }
    ]
    const hot: Record<string, Record<string, unknown>> = {}
    for (const spec of hotSpecs) {
      hot[spec.key] = measureHot({
        workRoot,
        baseDbPath: fixture.dbPath,
        key: spec.key,
        ...spec
      })
    }
    const spawnCountVerification = await verifySpawnCounts({
      workRoot,
      baseDbPath: fixture.dbPath,
      binary
    })
    const report = {
      generatedAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      loadavg: loadavg(),
      binary: { path: binary, sha256: binaryHash },
      fixture: { sessions: fixture.count },
      note: '会话读取链路耗时与进程创建对照；不代表整包启动、渲染或整体产品提速。',
      methodology: {
        cold: '每个样本使用独立 tsx 子进程，不执行任何预热调用；计时仅包住单次会话读取操作，不含子进程启动与模块导入。',
        hot: '子进程内先执行 warmup 次预热操作，再采集 reps 次样本；常驻增量与并发订阅样本在计时前已完成首次常驻加载。',
        concurrentSubscribe:
          '优化前每路订阅各自同步分页创建 4 个短命进程；优化后并发刷新由单飞加至多 1 个尾随合并，共享 1 个常驻进程。'
      },
      cold,
      hot,
      spawnCountVerification
    }
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`)
    console.log(JSON.stringify({ outPath, binaryHash, cold, hot, spawnCountVerification }, null, 2))
  } finally {
    rmSync(workRoot, { recursive: true, force: true })
  }
}

await main()
