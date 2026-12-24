import type {
  ShieldVmMemoryReclaim,
  ShieldVmMemoryReclaimReason,
  ShieldVmRuntimeStatus
} from '../../../../shared/security/shield-types'
import { dockerHost } from './shield-vm-runtime-probe'

/** Session containers Tavro itself created. Anything else is left untouched. */
export const TAVRO_SHIELD_CONTAINER_NAME = /^tavro-[a-f0-9-]{36}(-net)?$/

export type ShieldVmCommandRunner = (
  file: string,
  args: string[],
  timeoutMs?: number
) => Promise<string>

const KEPT_MESSAGE = '检测到还有其他容器在运行，已保留虚拟环境'
const ALREADY_MESSAGE = '虚拟环境已经暂停，内存已释放'
const RECLAIMED_MESSAGE = '已暂停虚拟环境释放内存'

const IDLE_REASON_MESSAGE: Record<ShieldVmMemoryReclaimReason, string> = {
  'active-sessions': '还有隔离会话在运行，已保留虚拟环境',
  'probe-unavailable': '暂时无法确认是否还有其他容器，已保留虚拟环境',
  'unsupported-backend': '当前虚拟环境不支持安全暂停，已保留运行，避免影响这台电脑上的其他软件。'
}

export function idleVmMemoryReclaim(reason: ShieldVmMemoryReclaimReason): ShieldVmMemoryReclaim {
  return { state: 'idle', reason, message: IDLE_REASON_MESSAGE[reason] }
}

export type ReclaimActionDeps = {
  run: ShieldVmCommandRunner
  probe: () => Promise<ShieldVmRuntimeStatus>
  retained: ReadonlySet<string>
  stillCurrent: () => boolean
  readStatus: () => ShieldVmMemoryReclaim
}

function linesOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

async function dockerLines(
  run: ShieldVmCommandRunner,
  host: string,
  args: string[],
  timeoutMs: number
): Promise<string[]> {
  return linesOf(await run('docker', ['--host', host, ...args], timeoutMs))
}

export async function removeOrphanTavroContainers(
  run: ShieldVmCommandRunner,
  host: string,
  retained: ReadonlySet<string>,
  timeoutMs = 3_000
): Promise<string[]> {
  const names = await dockerLines(run, host, ['ps', '-a', '--format', '{{.Names}}'], timeoutMs)
  const removed: string[] = []
  for (const name of names) {
    if (!TAVRO_SHIELD_CONTAINER_NAME.test(name) || retained.has(name)) {
      continue
    }
    await run('docker', ['--host', host, 'rm', '-f', name], timeoutMs)
    removed.push(name)
  }
  return removed
}

async function resolveEndpoint(
  probe: ReclaimActionDeps['probe']
): Promise<{ host: string; runtime: ShieldVmRuntimeStatus } | null> {
  const runtime = await probe()
  if (!runtime.vmName || runtime.backend === 'none') {
    return null
  }
  return { host: dockerHost(runtime.vmName, runtime.backend), runtime }
}

async function pauseRuntime(
  run: ShieldVmCommandRunner,
  runtime: ShieldVmRuntimeStatus,
  timeoutMs: number
): Promise<ShieldVmMemoryReclaim> {
  if (runtime.state === 'stopped' || runtime.state === 'missing') {
    return { state: 'reclaimed', message: ALREADY_MESSAGE }
  }
  if (runtime.backend === 'orbstack') {
    await run('orbctl', ['stop'], timeoutMs)
    return { state: 'reclaimed', message: RECLAIMED_MESSAGE }
  }
  if (
    runtime.backend === 'lima-vz' &&
    runtime.vmName &&
    /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,62}$/.test(runtime.vmName)
  ) {
    await run('limactl', ['stop', runtime.vmName], timeoutMs)
    return { state: 'reclaimed', message: RECLAIMED_MESSAGE }
  }
  return idleVmMemoryReclaim('unsupported-backend')
}

export async function pauseVmIfSafe(
  deps: ReclaimActionDeps,
  timeoutMs: number
): Promise<ShieldVmMemoryReclaim> {
  const endpoint = await resolveEndpoint(deps.probe)
  if (!deps.stillCurrent() || !endpoint) {
    return endpoint ? deps.readStatus() : idleVmMemoryReclaim('probe-unavailable')
  }
  if (deps.retained.size > 0) {
    return idleVmMemoryReclaim('active-sessions')
  }
  let ids: string[]
  let names: string[]
  try {
    ids = await dockerLines(deps.run, endpoint.host, ['ps', '-q'], timeoutMs)
    names =
      ids.length > 0
        ? await dockerLines(deps.run, endpoint.host, ['ps', '--format', '{{.Names}}'], timeoutMs)
        : []
  } catch {
    return idleVmMemoryReclaim('probe-unavailable')
  }
  if (names.some((name) => !TAVRO_SHIELD_CONTAINER_NAME.test(name))) {
    return { state: 'kept-other-containers', message: KEPT_MESSAGE }
  }
  if (ids.length > 0) {
    try {
      await removeOrphanTavroContainers(deps.run, endpoint.host, deps.retained, timeoutMs)
      ids = await dockerLines(deps.run, endpoint.host, ['ps', '-q'], timeoutMs)
    } catch {
      return idleVmMemoryReclaim('probe-unavailable')
    }
    if (ids.length > 0 || deps.retained.size > 0) {
      return idleVmMemoryReclaim('active-sessions')
    }
  }
  if (!deps.stillCurrent()) {
    return deps.readStatus()
  }
  return pauseRuntime(deps.run, endpoint.runtime, timeoutMs)
}

export async function classifyRunningContainers(
  deps: Pick<ReclaimActionDeps, 'run' | 'probe' | 'retained'>,
  timeoutMs = 3_000
): Promise<'empty' | 'foreign' | 'busy' | 'unknown'> {
  const endpoint = await resolveEndpoint(deps.probe).catch(() => null)
  if (!endpoint) {
    return 'unknown'
  }
  try {
    const ids = await dockerLines(deps.run, endpoint.host, ['ps', '-q'], timeoutMs)
    if (ids.length === 0) {
      return deps.retained.size > 0 ? 'busy' : 'empty'
    }
    const names = await dockerLines(
      deps.run,
      endpoint.host,
      ['ps', '--format', '{{.Names}}'],
      timeoutMs
    )
    if (names.some((name) => !TAVRO_SHIELD_CONTAINER_NAME.test(name))) {
      return 'foreign'
    }
    return 'busy'
  } catch {
    return 'unknown'
  }
}

export async function sweepKnownHost(
  deps: Pick<ReclaimActionDeps, 'run' | 'probe' | 'retained'>,
  timeoutMs = 3_000
): Promise<void> {
  const endpoint = await resolveEndpoint(deps.probe).catch(() => null)
  if (!endpoint) {
    return
  }
  await removeOrphanTavroContainers(deps.run, endpoint.host, deps.retained, timeoutMs).catch(
    () => undefined
  )
}
