import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  checkCriticalImmediate,
  checkRapidSessionSwitching,
  runFoldBenchmark
} from './tool-fold-benchmark-scenarios'
import { runTypingBenchmark } from './tool-fold-benchmark-typing'

const outputPath = process.argv[2]
const rounds = 3

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

type Timing = {
  totalMs: number
  appendP50Ms: number
  appendP95Ms: number
  updateP50Ms: number
  updateP95Ms: number
}
type Latency = {
  inputEvents: number
  inputP50Ms: number
  inputP95Ms: number
  inputMaxMs: number
  totalWorkMs: number
  flushes: number
  renderedRows: number
}
function medianTiming(rows: readonly Timing[]): Timing {
  return {
    totalMs: median(rows.map((row) => row.totalMs)),
    appendP50Ms: median(rows.map((row) => row.appendP50Ms)),
    appendP95Ms: median(rows.map((row) => row.appendP95Ms)),
    updateP50Ms: median(rows.map((row) => row.updateP50Ms)),
    updateP95Ms: median(rows.map((row) => row.updateP95Ms))
  }
}
function medianLatency(rows: readonly Latency[]): Latency {
  return {
    inputEvents: median(rows.map((row) => row.inputEvents)),
    inputP50Ms: median(rows.map((row) => row.inputP50Ms)),
    inputP95Ms: median(rows.map((row) => row.inputP95Ms)),
    inputMaxMs: median(rows.map((row) => row.inputMaxMs)),
    totalWorkMs: median(rows.map((row) => row.totalWorkMs)),
    flushes: median(rows.map((row) => row.flushes)),
    renderedRows: median(rows.map((row) => row.renderedRows))
  }
}
function aggregateFold(runs: ReturnType<typeof runFoldBenchmark>[]) {
  const first = runs[0]!
  return {
    toolCalls: first.toolCalls,
    operations: first.operations,
    historyPrefixMessages: first.historyPrefixMessages,
    rounds,
    beforeFull: medianTiming(runs.map((run) => run.beforeFull)),
    beforeLastGroup: medianTiming(runs.map((run) => run.beforeLastGroup)),
    afterIncremental: medianTiming(runs.map((run) => run.afterIncremental)),
    parity: {
      checksPerRound: first.parity.checks,
      totalChecks: runs.reduce((sum, run) => sum + run.parity.checks, 0),
      parity: runs.every((run) => run.parity.parity)
    }
  }
}
function aggregateTyping(runs: ReturnType<typeof runTypingBenchmark>[]) {
  const first = runs[0]!
  return {
    toolCalls: first.toolCalls,
    inputIntervalMs: first.inputIntervalMs,
    batchWindowMs: first.batchWindowMs,
    rounds,
    beforeFull: medianLatency(runs.map((run) => run.beforeFull)),
    beforeLastGroup: medianLatency(runs.map((run) => run.beforeLastGroup)),
    afterIncrementalBatched: medianLatency(runs.map((run) => run.afterIncrementalBatched))
  }
}

// Warm both engines before timing so JIT tiers do not bias the first measured mode.
runFoldBenchmark(50)
runTypingBenchmark(50)

const foldRuns = Array.from({ length: rounds }, () => runFoldBenchmark(1000))
const typingRuns = Array.from({ length: rounds }, () => runTypingBenchmark(1000))
const results = {
  generatedAt: new Date().toISOString(),
  runtime: process.version,
  methodology:
    'Each timing scenario ran three measured rounds after a 50-call warmup; reported values are medians of the rounds. Input latency is simulated on a virtual event loop using measured callback durations, with one tool operation every 1 ms (2,000 operations over 2,000 ms virtual time) and input events every 8 ms.',
  scenarios: {
    fold1000ToolCalls: aggregateFold(foldRuns),
    typingDuringToolCalls: aggregateTyping(typingRuns),
    rapidSessionSwitching: checkRapidSessionSwitching(),
    criticalImmediate: checkCriticalImmediate()
  }
}
const serialized = `${JSON.stringify(results, null, 2)}\n`
if (outputPath) {
  writeFileSync(resolve(outputPath), serialized)
}
process.stdout.write(serialized)
