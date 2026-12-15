import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runFoldBenchmark } from './tool-fold-benchmark-fold'
import {
  checkCriticalImmediate,
  checkLatestTurnImmediate,
  checkRapidSessionSwitching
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
  flushes: number
  renderedRows: number
  renderedBlocks: number
}
type Latency = {
  inputEvents: number
  inputP50Ms: number
  inputP95Ms: number
  inputMaxMs: number
  totalWorkMs: number
  flushes: number
  renderedRows: number
  renderedBlocks: number
}

function medianTiming(rows: readonly Timing[]): Timing {
  return {
    totalMs: median(rows.map((row) => row.totalMs)),
    appendP50Ms: median(rows.map((row) => row.appendP50Ms)),
    appendP95Ms: median(rows.map((row) => row.appendP95Ms)),
    updateP50Ms: median(rows.map((row) => row.updateP50Ms)),
    updateP95Ms: median(rows.map((row) => row.updateP95Ms)),
    flushes: median(rows.map((row) => row.flushes)),
    renderedRows: median(rows.map((row) => row.renderedRows)),
    renderedBlocks: median(rows.map((row) => row.renderedBlocks))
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
    renderedRows: median(rows.map((row) => row.renderedRows)),
    renderedBlocks: median(rows.map((row) => row.renderedBlocks))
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
    incrementalOnly: medianTiming(runs.map((run) => run.incrementalOnly)),
    batchOnlyLegacyFull: medianTiming(runs.map((run) => run.batchOnlyLegacyFull)),
    batchOnlyLegacyLastGroup: medianTiming(runs.map((run) => run.batchOnlyLegacyLastGroup)),
    incrementalBatched: medianTiming(runs.map((run) => run.incrementalBatched)),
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
    incrementalOnly: medianLatency(runs.map((run) => run.incrementalOnly)),
    batchOnlyLegacyFull: medianLatency(runs.map((run) => run.batchOnlyLegacyFull)),
    batchOnlyLegacyLastGroup: medianLatency(runs.map((run) => run.batchOnlyLegacyLastGroup)),
    incrementalBatched: medianLatency(runs.map((run) => run.incrementalBatched))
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
    'All four comparison groups use the identical 1,000-tool-call fixture (1,000 appends + 1,000 status revisions, 100-message history prefix). Each timing scenario ran three measured rounds after a 50-call warmup; reported values are medians. Fold groups: legacy no-batch folds synchronously per operation; batched groups simulate operations arriving every 1 ms with a 16 ms short-window flush. Typing groups: all groups use a virtual event loop with operations every 1 ms (2,000 operations over 2,000 ms virtual time) and input events every 8 ms. Both benchmark scripts read every folded row row.blocks.length at simulated render commit/flush points for symmetry with the eager legacy fold.',
  scenarios: {
    fold1000ToolCalls: aggregateFold(foldRuns),
    typingDuringToolCalls: aggregateTyping(typingRuns),
    rapidSessionSwitching: checkRapidSessionSwitching(),
    criticalImmediate: checkCriticalImmediate(),
    latestTurnImmediate: checkLatestTurnImmediate()
  }
}
const serialized = `${JSON.stringify(results, null, 2)}\n`
if (outputPath) {
  writeFileSync(resolve(outputPath), serialized)
}
process.stdout.write(serialized)
