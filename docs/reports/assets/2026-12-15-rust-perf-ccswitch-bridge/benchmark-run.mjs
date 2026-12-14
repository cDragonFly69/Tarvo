import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ASSET_DIR = import.meta.dirname
const ROOT = resolve(ASSET_DIR, '../../../..')
const TSX = join(ROOT, 'node_modules/.bin/tsx')
const HOST_SCRIPT = join(ASSET_DIR, 'benchmark-host.mjs')
const CYCLES = 3
const RUNS_PER_PROCESS = 2

function runMode(mode) {
  const result = spawnSync(TSX, ['--conditions=tavro-source', HOST_SCRIPT, mode], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, BENCH_MEASURED_RUNS: String(RUNS_PER_PROCESS) }
  })
  if (result.status !== 0) {
    throw new Error(`benchmark ${mode} failed: ${result.stderr || result.stdout}`)
  }
  return JSON.parse(result.stdout.trim())
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
}

function aggregate(samples) {
  const summary = {}
  for (const key of Object.keys(samples[0])) {
    if (typeof samples[0][key] !== 'number') {
      continue
    }
    const values = samples.map((sample) => sample[key])
    summary[key] = {
      mean: mean(values),
      median: median(values),
      min: Math.min(...values),
      max: Math.max(...values)
    }
  }
  return summary
}

const collected = { legacy: [], rust: [] }
let config
for (let cycle = 0; cycle < CYCLES; cycle += 1) {
  for (const mode of ['legacy', 'rust']) {
    const result = runMode(mode)
    config = { concurrency: result.config.concurrency, warmupRuns: result.config.warmupRuns }
    collected[mode].push(...result.samples)
  }
}
const results = {
  config: {
    ...config,
    hostProcessesPerMode: CYCLES,
    measuredRunsPerMode: collected.legacy.length
  },
  modes: {
    legacy: { samples: collected.legacy, summary: aggregate(collected.legacy) },
    rust: { samples: collected.rust, summary: aggregate(collected.rust) }
  }
}
writeFileSync(join(ASSET_DIR, 'benchmark-results.json'), `${JSON.stringify(results, null, 2)}\n`)
process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
