import { readFileSync } from 'node:fs'
import { GROUPS } from './renderer-gpu-fixture.mjs'

const round = (value) => Math.round(value * 100) / 100

export function median(values) {
  if (values.length === 0) {
    return 0
  }
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
}

export function percentile(values, fraction) {
  if (values.length === 0) {
    return 0
  }
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)
  return sorted[index]
}

export function summarizeValues(values) {
  if (values.length === 0) {
    return { count: 0, mean: 0, median: 0, p95: 0, min: 0, max: 0 }
  }
  const sorted = [...values].sort((left, right) => left - right)
  return {
    count: values.length,
    mean: round(values.reduce((sum, value) => sum + value, 0) / values.length),
    median: round(median(values)),
    p95: round(percentile(sorted, 0.95)),
    min: round(sorted[0]),
    max: round(sorted.at(-1))
  }
}

function findProcess(entry, pid) {
  return entry.processes.find((process) => process.pid === pid) ?? null
}

/** Converts raw getAppMetrics snapshots into per-interval CPU percent for main, renderer and GPU. */
export function computeCpuSeries(samples, pids) {
  const ordered = [...samples].sort((left, right) => left.at - right.at)
  const series = []
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]
    const current = ordered[index]
    const elapsedMs = current.at - previous.at
    if (elapsedMs <= 0) {
      continue
    }
    const cpuFor = (pid) => {
      if (typeof pid !== 'number') {
        return null
      }
      const before = findProcess(previous, pid)
      const after = findProcess(current, pid)
      if (!before || !after) {
        return null
      }
      if (
        typeof before.cumulativeCPUUsage === 'number' &&
        typeof after.cumulativeCPUUsage === 'number'
      ) {
        const delta = Math.max(0, after.cumulativeCPUUsage - before.cumulativeCPUUsage)
        return round((delta / (elapsedMs / 1000)) * 100)
      }
      return typeof after.percentCPUUsage === 'number' ? round(after.percentCPUUsage) : null
    }
    series.push({
      at: new Date(current.at).toISOString(),
      elapsedMs,
      main: cpuFor(pids.main),
      renderer: cpuFor(pids.renderer),
      gpu: cpuFor(pids.gpu)
    })
  }
  return series
}

function compactSeries(series, key) {
  return series.map((sample) => sample[key]).filter((value) => typeof value === 'number')
}

export function summarizeCpuSeries(series) {
  return {
    samples: series.length,
    main: summarizeValues(compactSeries(series, 'main')),
    renderer: summarizeValues(compactSeries(series, 'renderer')),
    gpu: summarizeValues(compactSeries(series, 'gpu'))
  }
}

/** Keeps only full one-second buckets; drops the trailing partial second and its empty 0 bucket. */
export function completeSecondFrameBuckets(fps) {
  const raw = Array.isArray(fps?.buckets)
    ? fps.buckets.filter((bucket) => typeof bucket === 'number' && Number.isFinite(bucket))
    : []
  if (raw.length === 0) {
    return []
  }
  const elapsedMs =
    typeof fps?.elapsedMs === 'number' && Number.isFinite(fps.elapsedMs) && fps.elapsedMs > 0
      ? fps.elapsedMs
      : raw.length * 1000
  const completeSeconds = Math.max(1, Math.floor(elapsedMs / 1000))
  return raw.slice(0, Math.min(raw.length, completeSeconds))
}

export function summarizeFrameBuckets(buckets) {
  const values = buckets.filter((bucket) => typeof bucket === 'number' && Number.isFinite(bucket))
  const totalFrames = values.reduce((sum, value) => sum + value, 0)
  return {
    frames: totalFrames,
    buckets: values,
    meanFps: values.length === 0 ? 0 : round(totalFrames / values.length),
    medianFps: round(median(values)),
    p95Fps: round(percentile(values, 0.95)),
    minFps: values.length === 0 ? 0 : Math.min(...values),
    maxFps: values.length === 0 ? 0 : Math.max(...values)
  }
}

export function summarizeRound(roundResult) {
  const sample = roundResult.phases.sample
  const completeBuckets = completeSecondFrameBuckets(sample.fps)
  const bucketSummary = summarizeFrameBuckets(completeBuckets)
  return {
    group: roundResult.group,
    round: roundResult.round,
    durationMs: sample.durationMs,
    mainMedian: sample.cpu.main.median,
    mainP95: sample.cpu.main.p95,
    rendererMedian: sample.cpu.renderer.median,
    rendererP95: sample.cpu.renderer.p95,
    gpuMedian: sample.cpu.gpu.median,
    gpuP95: sample.cpu.gpu.p95,
    fpsMean:
      typeof sample.fps.fps === 'number' && Number.isFinite(sample.fps.fps)
        ? sample.fps.fps
        : sample.fps.meanFps,
    fpsMedian: bucketSummary.medianFps,
    fpsCompleteBucketCount: completeBuckets.length,
    commits: sample.metrics.commits,
    renderedFibers: sample.metrics.renderedFibers,
    domMutations: sample.metrics.domMutations,
    runningAnimationCount: sample.snapshot.runningAnimationCount,
    eventsAppended: sample.events.appended
  }
}

export function summarizeRounds(rounds) {
  const summary = {}
  for (const group of GROUPS) {
    const groupRounds = rounds.filter((entry) => entry.group === group.id)
    if (groupRounds.length === 0) {
      continue
    }
    const perRound = groupRounds.map(summarizeRound)
    const pooledCpu = {
      main: [],
      renderer: [],
      gpu: []
    }
    const pooledFps = []
    for (const entry of groupRounds) {
      const series = entry.phases.sample.cpuSeries
      pooledCpu.main.push(...compactSeries(series, 'main'))
      pooledCpu.renderer.push(...compactSeries(series, 'renderer'))
      pooledCpu.gpu.push(...compactSeries(series, 'gpu'))
      pooledFps.push(...completeSecondFrameBuckets(entry.phases.sample.fps))
    }
    summary[group.id] = {
      label: group.label,
      rounds: groupRounds.length,
      roundsDetail: perRound,
      main: summarizeValues(pooledCpu.main),
      renderer: summarizeValues(pooledCpu.renderer),
      gpu: summarizeValues(pooledCpu.gpu),
      fps: summarizeFrameBuckets(pooledFps),
      fpsRoundMean: summarizeValues(perRound.map((entry) => entry.fpsMean)),
      commitsPerSample: summarizeValues(perRound.map((entry) => entry.commits)),
      renderedFibersPerSample: summarizeValues(perRound.map((entry) => entry.renderedFibers)),
      runningAnimationCount: summarizeValues(perRound.map((entry) => entry.runningAnimationCount)),
      eventsAppended: summarizeValues(perRound.map((entry) => entry.eventsAppended))
    }
  }
  return summary
}

export function aggregateJsonl(jsonlPath) {
  const lines = readFileSync(jsonlPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  return {
    benchmark: 'tavro-renderer-gpu-idle',
    aggregatedAt: new Date().toISOString(),
    commit: lines.at(-1)?.commit ?? null,
    rounds: lines,
    summary: summarizeRounds(lines)
  }
}
