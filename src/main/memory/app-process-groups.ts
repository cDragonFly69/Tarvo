import { getAppEnvironment, type AppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { AppMemory, UsageValues } from '../../shared/diagnostics/process-stats-types'
import { getLocalDaemonPid } from './local-daemon-pid'
import type { ProcIndex } from './process-index'
import { clampMemoryMetric, optionalCommitField } from './memory-snapshot-values'

export type AppBucketsRaw = Omit<AppMemory, 'history'>
export type MetricBucket = { cpu: number; memory: number; privateMemory: number }

function electronMetricMemoryBytes(
  proc: ReturnType<AppEnvironment['getAppMetrics']>[number],
  processIndex: ProcIndex
): number {
  const hostMemory = processIndex.byPid.get(proc.pid)?.memory
  if (typeof hostMemory === 'number' && Number.isFinite(hostMemory) && hostMemory > 0) {
    return hostMemory
  }
  // Prefer host RSS over shared macOS Electron mappings; retain Electron fallback for vanished processes.
  return clampMemoryMetric(proc.memory?.workingSetSize) * 1024
}

export function isRustEngineProcessName(name: string | undefined): boolean {
  return name?.toLowerCase() === 'tavro-rust'
}

/** Direct tavro-rust engine children of main, excluding Electron helpers and processes already claimed by a tree. */
export function rustEngineUsageFromIndex(
  processIndex: ProcIndex,
  mainPid: number,
  electronPids: ReadonlySet<number>,
  excludedPids: ReadonlySet<number> = new Set<number>(),
  countedPids: Set<number> = new Set<number>()
): MetricBucket {
  const bucket: MetricBucket = { cpu: 0, memory: 0, privateMemory: 0 }
  for (const pid of processIndex.childrenOf.get(mainPid) ?? []) {
    if (electronPids.has(pid) || excludedPids.has(pid) || countedPids.has(pid)) {
      continue
    }
    const row = processIndex.byPid.get(pid)
    if (!row || !isRustEngineProcessName(row.name)) {
      continue
    }
    countedPids.add(pid)
    bucket.cpu += row.cpu
    bucket.memory += row.memory
    bucket.privateMemory += clampMemoryMetric(row.privateMemory)
  }
  return bucket
}

export function bucketElectronMetrics(
  processIndex: ProcIndex,
  excludedPids: ReadonlySet<number> = new Set<number>(),
  options: {
    metrics?: ReturnType<AppEnvironment['getAppMetrics']>
    mainPid?: number
    daemonPid?: number | null
  } = {}
): AppBucketsRaw {
  const main: MetricBucket = { cpu: 0, memory: 0, privateMemory: 0 }
  const renderer: MetricBucket = { cpu: 0, memory: 0, privateMemory: 0 }
  const gpu: MetricBucket = { cpu: 0, memory: 0, privateMemory: 0 }
  const backgroundServices: MetricBucket = { cpu: 0, memory: 0, privateMemory: 0 }
  const rustEngines: MetricBucket = { cpu: 0, memory: 0, privateMemory: 0 }
  const countedPids = new Set<number>()

  const metrics = options.metrics ?? getAppEnvironment().getAppMetrics()
  const mainPid = options.mainPid ?? process.pid
  const electronPids = new Set<number>()
  for (const proc of metrics) {
    electronPids.add(proc.pid)
    const cpu = clampMemoryMetric(proc.cpu?.percentCPUUsage)
    const memoryBytes = electronMetricMemoryBytes(proc, processIndex)
    // Electron does not report helper-process commit; reuse the host sweep.
    const privateBytes = clampMemoryMetric(processIndex.byPid.get(proc.pid)?.privateMemory)

    const type = (typeof proc.type === 'string' ? proc.type : '').toLowerCase()
    let target = backgroundServices
    if (type === 'browser') {
      target = main
    } else if (type === 'renderer' || type === 'tab') {
      target = renderer
    } else if (type === 'gpu') {
      target = gpu
    }

    target.cpu += cpu
    target.memory += memoryBytes
    target.privateMemory += privateBytes
  }

  // The terminal daemon is detached from Electron, so getAppMetrics omits it; its PTY children stay with their worktrees.
  const daemonPid = options.daemonPid === undefined ? getLocalDaemonPid() : options.daemonPid
  const daemon = daemonPid === null ? undefined : processIndex.byPid.get(daemonPid)
  if (daemon && !electronPids.has(daemon.pid) && !excludedPids.has(daemon.pid)) {
    // A detached Rust terminal daemon belongs with the other Rust engines.
    const target = isRustEngineProcessName(daemon.name) ? rustEngines : backgroundServices
    target.cpu += daemon.cpu
    target.memory += daemon.memory
    target.privateMemory += clampMemoryMetric(daemon.privateMemory)
    countedPids.add(daemon.pid)
  }

  const engineUsage = rustEngineUsageFromIndex(
    processIndex,
    mainPid,
    electronPids,
    excludedPids,
    countedPids
  )
  rustEngines.cpu += engineUsage.cpu
  rustEngines.memory += engineUsage.memory
  rustEngines.privateMemory += engineUsage.privateMemory
  const other: MetricBucket = {
    cpu: gpu.cpu + backgroundServices.cpu + rustEngines.cpu,
    memory: gpu.memory + backgroundServices.memory + rustEngines.memory,
    privateMemory: gpu.privateMemory + backgroundServices.privateMemory + rustEngines.privateMemory
  }

  const usage = (bucket: MetricBucket): UsageValues => ({
    cpu: bucket.cpu,
    memory: bucket.memory,
    ...optionalCommitField(processIndex.hasPrivateMemory, bucket.privateMemory)
  })

  return {
    main: usage(main),
    renderer: usage(renderer),
    other: usage(other),
    gpu: usage(gpu),
    backgroundServices: usage(backgroundServices),
    rustEngines: usage(rustEngines),
    ...usage({
      cpu: main.cpu + renderer.cpu + other.cpu,
      memory: main.memory + renderer.memory + other.memory,
      privateMemory: main.privateMemory + renderer.privateMemory + other.privateMemory
    })
  }
}
