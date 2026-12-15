// Pure metric differencing, CPU summary, and round aggregation for the hidden-session benchmark.
import { readFileSync } from 'node:fs'

export function diffCounters(start, end) {
  const diffRecord = (left, right) => {
    const result = {}
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const delta = (right[key] ?? 0) - (left[key] ?? 0)
      if (delta !== 0) {
        result[key] = delta
      }
    }
    return result
  }
  return {
    commits: end.counters.commits - start.counters.commits,
    renderedFibers: end.counters.renderedFibers - start.counters.renderedFibers,
    totalFiberNodes: end.counters.totalFiberNodes - start.counters.totalFiberNodes,
    listenerCallsByCategory: diffRecord(
      start.counters.listenerCallsByCategory,
      end.counters.listenerCallsByCategory
    ),
    notifiedChannelsByCategory: diffRecord(
      start.counters.notifiedChannelsByCategory,
      end.counters.notifiedChannelsByCategory
    ),
    notifyCalls: end.counters.notifyCalls - start.counters.notifyCalls,
    domMutations: diffRecord(start.counters.domMutations, end.counters.domMutations),
    longTasks: {
      count: end.counters.longTasks.count - start.counters.longTasks.count,
      totalMs:
        Math.round((end.counters.longTasks.totalMs - start.counters.longTasks.totalMs) * 100) / 100
    },
    commitTimes: end.counters.commitTimes.filter(
      (entry) => entry.at >= start.performanceNow && entry.at <= end.performanceNow
    )
  }
}

export function commitClusters(commitTimes, gapMs = 10_000) {
  const times = [...commitTimes].map((entry) => entry.at).sort((a, b) => a - b)
  const clusters = []
  for (const at of times) {
    const last = clusters.at(-1)
    if (last && at - last.lastAt < gapMs) {
      last.lastAt = at
      last.count += 1
    } else {
      clusters.push({ firstAt: at, lastAt: at, count: 1 })
    }
  }
  return clusters
}

export function summarizeSampledPhase(sampled, requestedDurationMs) {
  const rendererPerSample = sampled.samples.map((sample) =>
    sample.processes
      .filter((process) => process.kind === 'renderer')
      .reduce((sum, process) => sum + process.cpu, 0)
  )
  const totalPerSample = sampled.samples.map((sample) => sample.totalCpuPercent)
  const mean = (values) =>
    values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length
  const sorted = [...rendererPerSample].sort((a, b) => a - b)
  const percentile = (values, fraction) =>
    values.length === 0
      ? 0
      : values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)]
  const rendererProcessCounts = sampled.samples.map(
    (sample) => sample.processes.filter((process) => process.kind === 'renderer').length
  )
  const round = (value) => Math.round(value * 100) / 100
  return {
    requestedDurationMs,
    measuredDurationMs: sampled.samplingWindow.measuredDurationMs,
    sampleCount: sampled.samples.length,
    rendererMeanCpuPercent: round(mean(rendererPerSample)),
    rendererP95CpuPercent: round(percentile(sorted, 0.95)),
    rendererMaxCpuPercent: round(Math.max(0, ...rendererPerSample)),
    rendererMinCpuPercent: round(Math.min(0, ...rendererPerSample)),
    rendererProcessCountMax: Math.max(0, ...rendererProcessCounts),
    totalTreeMeanCpuPercent: round(mean(totalPerSample)),
    rendererCpuSamples: rendererPerSample.map(round)
  }
}

function summarizeValues(values) {
  if (!values.every((value) => typeof value === 'number')) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
  return {
    rounds: values.length,
    mean: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100,
    median: Math.round(median * 100) / 100,
    min: Math.min(...values),
    max: Math.max(...values)
  }
}

export function summarizeRounds(rounds) {
  const result = {}
  for (const arm of ['A', 'B']) {
    const armRounds = rounds.filter((round) => round.arm === arm)
    if (armRounds.length === 0) {
      continue
    }
    const pick = (pathFn) => armRounds.map(pathFn)
    result[arm] = {
      rounds: armRounds.length,
      hiddenRowsMountedAtStart: summarizeValues(
        pick((round) => round.setup.measurementStart.dom.hiddenRows)
      ),
      visibleRowsMountedAtStart: summarizeValues(
        pick((round) => round.setup.measurementStart.dom.visibleRows)
      ),
      rowChannelListenersAtStart: summarizeValues(
        pick((round) => round.setup.measurementStart.activeProjectionListenersByCategory.row ?? 0)
      ),
      childrenChannelListenersAtStart: summarizeValues(
        pick(
          (round) => round.setup.measurementStart.activeProjectionListenersByCategory.children ?? 0
        )
      ),
      projectionListenerTotalAtStart: summarizeValues(
        pick((round) => round.setup.measurementStart.activeProjectionListenerTotal)
      ),
      zustandActiveSubscriptionsAtStart: summarizeValues(
        pick((round) => round.setup.measurementStart.zustandActiveSubscriptions)
      ),
      idleRendererCpuPercent: summarizeValues(
        pick((round) => round.phases.idle.processCpu.rendererMeanCpuPercent)
      ),
      idleCommits: summarizeValues(pick((round) => round.phases.idle.metrics.commits)),
      idleRenderedFibers: summarizeValues(
        pick((round) => round.phases.idle.metrics.renderedFibers)
      ),
      idleHiddenRowListenerCalls: summarizeValues(
        pick((round) => round.phases.idle.metrics.listenerCallsByCategory.row ?? 0)
      ),
      idleTickClusters: summarizeValues(
        pick((round) => round.phases.idle.metrics.commitClusters.length)
      ),
      eventsRendererCpuPercent: summarizeValues(
        pick((round) => round.phases.events.processCpu.rendererMeanCpuPercent)
      ),
      eventsCommits: summarizeValues(pick((round) => round.phases.events.metrics.commits)),
      eventsRenderedFibers: summarizeValues(
        pick((round) => round.phases.events.metrics.renderedFibers)
      ),
      eventsRowListenerCalls: summarizeValues(
        pick((round) => round.phases.events.metrics.listenerCallsByCategory.row ?? 0)
      ),
      eventsChildrenListenerCalls: summarizeValues(
        pick((round) => round.phases.events.metrics.listenerCallsByCategory.children ?? 0)
      ),
      eventsHiddenRowDomMutations: summarizeValues(
        pick((round) => round.phases.events.metrics.domMutations.hiddenRow ?? 0)
      )
    }
  }
  return result
}

export function aggregateJsonl(jsonlPath) {
  const lines = readFileSync(jsonlPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  return {
    benchmark: 'tavro-hidden-session-render',
    aggregatedAt: new Date().toISOString(),
    commit: lines.at(-1)?.commit ?? null,
    rounds: lines,
    summary: summarizeRounds(lines)
  }
}
