import { runProcess } from '@tavro/process-host'
import type {
  ShieldSettings,
  ShieldVmMemoryReclaim,
  ShieldVmRuntimeStatus
} from '../../../../shared/security/shield-types'
import { buildHostEnv, probeShieldVmRuntime } from './shield-vm-runtime-probe'
import {
  classifyRunningContainers,
  idleVmMemoryReclaim,
  pauseVmIfSafe,
  sweepKnownHost,
  TAVRO_SHIELD_CONTAINER_NAME,
  type ShieldVmCommandRunner
} from './shield-vm-reclaim-actions'

export { TAVRO_SHIELD_CONTAINER_NAME, type ShieldVmCommandRunner }
export const VM_MEMORY_RECLAIM_DELAY_MS = 120_000
export const VM_QUIT_RECLAIM_TIMEOUT_MS = 2_500

const SCHEDULED_MESSAGE = '将在 2 分钟后暂停虚拟环境并释放内存'
const RECLAIMING_MESSAGE = '正在释放内存…'
const KEPT_MESSAGE = '检测到还有其他容器在运行，已保留虚拟环境'

export const IDLE_VM_MEMORY_RECLAIM: ShieldVmMemoryReclaim = { state: 'idle' }

type Timer = { cancel: () => void }

export type ShieldVmLifecycleDeps = {
  now?: () => number
  delayMs?: number
  schedule?: (fn: () => void, delayMs: number) => Timer
  run?: ShieldVmCommandRunner
  probe?: () => Promise<ShieldVmRuntimeStatus>
  onChange?: (status: ShieldVmMemoryReclaim) => void
}

const retained = new Set<string>()
let generation = 0
let timer: Timer | null = null
let status: ShieldVmMemoryReclaim = IDLE_VM_MEMORY_RECLAIM
let launchedByTavro = false
let deps: Required<Pick<ShieldVmLifecycleDeps, 'now' | 'delayMs' | 'schedule' | 'run' | 'probe'>> &
  Pick<ShieldVmLifecycleDeps, 'onChange'> = createDefaultDeps()

function createDefaultDeps(): typeof deps {
  return {
    now: () => Date.now(),
    delayMs: VM_MEMORY_RECLAIM_DELAY_MS,
    schedule: (fn, delayMs) => {
      const handle = setTimeout(fn, delayMs)
      return { cancel: () => clearTimeout(handle) }
    },
    run: defaultRun,
    probe: defaultProbe,
    onChange: undefined
  }
}

async function defaultRun(file: string, args: string[], timeoutMs = 8_000): Promise<string> {
  if (process.env.TAVRO_SHIELD_VM_RECLAIM_FAKE === '1') {
    return ''
  }
  const result = await runProcess({
    program: file,
    args,
    env: buildHostEnv(),
    timeoutMs,
    killOnOutputLimit: true
  })
  if (result.timedOut || result.code !== 0 || result.outputTruncated) {
    throw new Error(`Shield VM ${file} failed`)
  }
  return result.stdout.trim()
}

async function defaultProbe(): Promise<ShieldVmRuntimeStatus> {
  if (process.env.TAVRO_SHIELD_VM_RECLAIM_FAKE === '1') {
    return {
      available: true,
      backend: 'orbstack',
      version: 'fake',
      vmName: 'orbstack',
      state: 'running',
      installHint: '',
      installedAppName: 'OrbStack'
    }
  }
  return probeShieldVmRuntime()
}

function emit(next: ShieldVmMemoryReclaim): void {
  status = next
  deps.onChange?.(next)
}

function dropTimer(): void {
  generation += 1
  timer?.cancel()
  timer = null
}

export function readVmMemoryReclaim(): ShieldVmMemoryReclaim {
  return status
}

export function wasShieldVmLaunchedByTavro(): boolean {
  return launchedByTavro
}

export function markShieldVmLaunchedByTavro(): void {
  launchedByTavro = true
  dropTimer()
  if (status.state === 'scheduled' || status.state === 'reclaiming') {
    emit(IDLE_VM_MEMORY_RECLAIM)
  }
}

export function listRetainedShieldVmContainers(): ReadonlySet<string> {
  return retained
}

/** Keep a live session container (and its network sidecar) out of orphan cleanup. */
export function retainShieldVmContainer(name: string): () => void {
  const names = [name, `${name}-net`].filter((item) => TAVRO_SHIELD_CONTAINER_NAME.test(item))
  if (names.length === 0) {
    return () => undefined
  }
  for (const item of names) {
    retained.add(item)
  }
  cancelVmMemoryReclaim()
  return () => {
    for (const item of names) {
      retained.delete(item)
    }
  }
}

export function cancelVmMemoryReclaim(): void {
  dropTimer()
  if (status.state !== 'idle' || status.message || status.reason) {
    emit(IDLE_VM_MEMORY_RECLAIM)
  }
}

export function configureShieldVmLifecycleForTests(partial: ShieldVmLifecycleDeps): void {
  deps = { ...deps, ...partial }
}

export function resetShieldVmLifecycleForTests(): void {
  dropTimer()
  retained.clear()
  launchedByTavro = false
  status = IDLE_VM_MEMORY_RECLAIM
  deps = createDefaultDeps()
}

export function setShieldVmReclaimListener(
  listener: ((status: ShieldVmMemoryReclaim) => void) | undefined
): void {
  deps.onChange = listener
}

function actionDeps(gen: number): Parameters<typeof pauseVmIfSafe>[0] {
  return {
    run: deps.run,
    probe: deps.probe,
    retained,
    stillCurrent: () => gen === generation,
    readStatus: readVmMemoryReclaim
  }
}

function armTimer(): void {
  dropTimer()
  const gen = generation
  const scheduledAt = deps.now()
  const executeAt = scheduledAt + deps.delayMs
  emit({ state: 'scheduled', scheduledAt, executeAt, message: SCHEDULED_MESSAGE })
  timer = deps.schedule(() => {
    void (async () => {
      if (gen !== generation) {
        return
      }
      emit({ state: 'reclaiming', scheduledAt, executeAt, message: RECLAIMING_MESSAGE })
      const next = await pauseVmIfSafe(actionDeps(gen), 8_000).catch(() =>
        idleVmMemoryReclaim('probe-unavailable')
      )
      if (gen !== generation) {
        return
      }
      emit(next)
    })()
  }, deps.delayMs)
}

export async function handleShieldIsolationTransition(input: {
  before: ShieldSettings
  after: ShieldSettings
  deferredSessions: number
}): Promise<void> {
  const beforeVm = input.before.enabled && input.before.isolationTier === 'vm-isolation'
  const afterVm = input.after.enabled && input.after.isolationTier === 'vm-isolation'
  if (afterVm) {
    cancelVmMemoryReclaim()
    return
  }
  if (input.after.autoStopVmOnClose === false) {
    cancelVmMemoryReclaim()
  }
  if (!beforeVm) {
    return
  }
  const context = { run: deps.run, probe: deps.probe, retained }
  await sweepKnownHost(context)
  if (input.after.autoStopVmOnClose === false) {
    return
  }
  if (input.deferredSessions > 0 || retained.size > 0) {
    emit(idleVmMemoryReclaim('active-sessions'))
    return
  }
  const running = await classifyRunningContainers(context)
  if (running === 'foreign') {
    emit({ state: 'kept-other-containers', message: KEPT_MESSAGE })
    return
  }
  if (running === 'busy') {
    emit(idleVmMemoryReclaim('active-sessions'))
    return
  }
  if (running === 'unknown') {
    emit(idleVmMemoryReclaim('probe-unavailable'))
    return
  }
  armTimer()
}

export async function reclaimVmMemoryNow(): Promise<ShieldVmMemoryReclaim> {
  dropTimer()
  const gen = generation
  emit({ state: 'reclaiming', message: RECLAIMING_MESSAGE })
  const next = await pauseVmIfSafe(actionDeps(gen), 15_000).catch(() =>
    idleVmMemoryReclaim('probe-unavailable')
  )
  if (gen !== generation) {
    return readVmMemoryReclaim()
  }
  emit(next)
  return next
}

export async function reclaimShieldVmOnQuit(input: {
  autoStop: boolean
  launchedByTavro: boolean
  timeoutMs?: number
}): Promise<void> {
  if (!input.autoStop && !input.launchedByTavro) {
    return
  }
  const timeoutMs = input.timeoutMs ?? VM_QUIT_RECLAIM_TIMEOUT_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  const work = (async () => {
    await sweepKnownHost({ run: deps.run, probe: deps.probe, retained }, Math.min(1_000, timeoutMs))
    if (!input.launchedByTavro) {
      return
    }
    const next = await pauseVmIfSafe(actionDeps(generation), Math.min(1_000, timeoutMs))
    if (next.state === 'reclaimed') {
      emit(next)
    }
  })().catch(() => undefined)
  try {
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
        timer.unref?.()
      })
    ])
  } finally {
    timer?.unref?.()
    clearTimeout(timer)
  }
}
