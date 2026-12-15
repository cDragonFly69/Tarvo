#!/usr/bin/env node
// Controlled four-group baseline for a chat page: background vs foreground, idle vs fixed-rate tool events.
import { createRequire } from 'node:module'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DEFAULT_EVENT_INTERVAL_MS, GROUPS, GROUP_IDS, gitHead } from './renderer-gpu-fixture.mjs'
import { aggregateJsonl, summarizeRounds } from './renderer-gpu-idle-report.mjs'
import { buildAppIfNeeded, ROOT } from './renderer-gpu-runtime.mjs'
import { runGroupRound } from './renderer-gpu-group-run.mjs'

const require = createRequire(import.meta.url)

function parseArgs(argv) {
  const options = {
    groups: [...GROUP_IDS],
    rounds: 3,
    roundNumbers: null,
    warmupMs: 15_000,
    sampleMs: 60_000,
    intervalMs: 1_000,
    fpsProbeMs: 5_000,
    eventIntervalMs: DEFAULT_EVENT_INTERVAL_MS,
    output: null,
    resultsJsonl: null,
    aggregate: null,
    skipBuild: false
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const readValue = () => {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error(`Missing value for ${arg}`)
      }
      index += 1
      return value
    }
    if (arg === '--') {
      continue
    } else if (arg === '--groups') {
      options.groups = readValue()
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    } else if (arg === '--rounds') {
      options.rounds = Number(readValue())
    } else if (arg === '--round-numbers') {
      options.roundNumbers = readValue()
        .split(',')
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isFinite(value))
    } else if (arg === '--warmup-ms') {
      options.warmupMs = Number(readValue())
    } else if (arg === '--sample-ms') {
      options.sampleMs = Number(readValue())
    } else if (arg === '--interval-ms') {
      options.intervalMs = Number(readValue())
    } else if (arg === '--fps-probe-ms') {
      options.fpsProbeMs = Number(readValue())
    } else if (arg === '--event-interval-ms') {
      options.eventIntervalMs = Number(readValue())
    } else if (arg === '--output') {
      options.output = readValue()
    } else if (arg === '--results-jsonl') {
      options.resultsJsonl = readValue()
    } else if (arg === '--aggregate') {
      options.aggregate = readValue()
    } else if (arg === '--skip-build') {
      options.skipBuild = true
    } else if (arg === '--help') {
      printUsage()
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  for (const key of [
    'rounds',
    'warmupMs',
    'sampleMs',
    'intervalMs',
    'fpsProbeMs',
    'eventIntervalMs'
  ]) {
    if (!Number.isFinite(options[key]) || options[key] < 0) {
      throw new Error(`Invalid --${key}: ${options[key]}`)
    }
  }
  if (options.groups.some((group) => !GROUP_IDS.includes(group))) {
    throw new Error(`--groups accepts only ${GROUP_IDS.join(', ')}`)
  }
  if (options.intervalMs < 250) {
    throw new Error('--interval-ms must be at least 250')
  }
  return options
}

function printUsage() {
  console.log(
    `Usage: node config/scripts/performance/renderer-gpu-idle/run-renderer-gpu-idle-benchmark.mjs [options]\n\n` +
      `  --groups a,b            Groups to run (default ${GROUP_IDS.join(',')})\n` +
      `  --rounds <n>            Interleaved rounds (default 3)\n` +
      `  --round-numbers 1,2     Subset of round numbers to run\n` +
      `  --warmup-ms <n>         Settle time before each sample (default 15000)\n` +
      `  --sample-ms <n>         CPU sample window per group (default 60000)\n` +
      `  --interval-ms <n>       CPU sampling cadence (default 1000)\n` +
      `  --fps-probe-ms <n>      Frame probe after CPU sample, excluded from CPU (default 5000)\n` +
      `  --event-interval-ms <n> Tool event replay interval (default 250)\n` +
      `  --skip-build            Reuse out/main/index.js\n` +
      `  --output <path>         Write JSON result for this run\n` +
      `  --results-jsonl <path>  Append one JSON line per completed group\n` +
      `  --aggregate <jsonl>     Aggregate a JSONL file into --output\n`
  )
}

function rotateOrder(groups, round) {
  const shift = (((round - 1) % groups.length) + groups.length) % groups.length
  return [...groups.slice(shift), ...groups.slice(0, shift)]
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.aggregate) {
    const aggregate = aggregateJsonl(options.aggregate)
    const text = `${JSON.stringify(aggregate, null, 2)}\n`
    if (options.output) {
      mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true })
      writeFileSync(options.output, text)
      console.log(`[renderer-gpu-idle] wrote aggregate ${options.output}`)
    } else {
      console.log(text)
    }
    return
  }
  buildAppIfNeeded(options.skipBuild)
  const electronPath = require('electron')
  if (typeof electronPath !== 'string') {
    throw new Error('electron executable path was not resolved')
  }
  const selectedGroups = GROUPS.filter((group) => options.groups.includes(group.id))
  const roundNumbers =
    options.roundNumbers ?? Array.from({ length: options.rounds }, (_, index) => index + 1)
  const rounds = []
  const runOrder = []
  for (const round of roundNumbers) {
    const ordered = rotateOrder(selectedGroups, round)
    runOrder.push({ round, order: ordered.map((group) => group.id) })
    for (const group of ordered) {
      console.log(
        `[renderer-gpu-idle] group=${group.id} round=${round} warmup=${options.warmupMs}ms sample=${options.sampleMs}ms`
      )
      const result = await runGroupRound({ group, round, options, electronPath })
      rounds.push(result)
      if (options.resultsJsonl) {
        mkdirSync(path.dirname(path.resolve(options.resultsJsonl)), { recursive: true })
        appendFileSync(options.resultsJsonl, `${JSON.stringify(result)}\n`)
      }
      const sample = result.phases.sample
      console.log(
        `[renderer-gpu-idle] ${JSON.stringify({
          group: group.id,
          round,
          mainMedian: sample.cpu.main.median,
          mainP95: sample.cpu.main.p95,
          rendererMedian: sample.cpu.renderer.median,
          rendererP95: sample.cpu.renderer.p95,
          gpuMedian: sample.cpu.gpu.median,
          gpuP95: sample.cpu.gpu.p95,
          fps: sample.fps.fps,
          frames: sample.fps.framesReported,
          events: sample.events.appended,
          commits: sample.metrics.commits,
          animations: sample.snapshot.runningAnimationCount
        })}`
      )
    }
  }
  const payload = {
    benchmark: 'tavro-renderer-gpu-idle',
    generatedAt: new Date().toISOString(),
    options,
    commit: gitHead(ROOT),
    runOrder,
    rounds,
    summary: summarizeRounds(rounds)
  }
  if (options.output) {
    mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true })
    writeFileSync(options.output, `${JSON.stringify(payload, null, 2)}\n`)
    console.log(`[renderer-gpu-idle] wrote ${options.output}`)
  }
}

main().catch((error) => {
  console.error(error?.stack || error)
  process.exitCode = 1
})
