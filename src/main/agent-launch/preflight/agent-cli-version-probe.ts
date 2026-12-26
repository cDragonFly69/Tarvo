import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import {
  assertStructuredAgentResolutionCurrent,
  type StructuredAgentResolutionOperation
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import {
  compareAppVersions,
  parseCliVersion
} from '../../../shared/app-lifecycle/identity/app-version'
import { runProcess } from '@tavro/process-host'
import { agentCliMinimumVersion } from './agent-cli-minimum-version'
import type { ProcessSpec } from '@tavro/process-host/process-spec'

type CachedCliVersionEntry = {
  stamp: string
  version: string
}

const MAX_CLI_VERSION_CACHE_ENTRIES = 64
const cliVersionCache = new Map<string, CachedCliVersionEntry>()

export function clearAgentCliVersionCacheForTests(): void {
  cliVersionCache.clear()
}

function cliVersionCacheKey(program: string, prefixArgs: readonly string[]): string {
  return prefixArgs.length === 0 ? program : `${program}\0${prefixArgs.join('\0')}`
}

async function statFileIdentity(filePath: string): Promise<string | null> {
  try {
    const info = await stat(filePath)
    if (!info.isFile()) {
      return null
    }
    const resolvedPath = await realpath(filePath).catch(() => filePath)
    return `${resolvedPath}:${info.ino}:${info.mtimeMs}:${info.size}`
  } catch {
    return null
  }
}

async function statExecutableStamp(
  program: string,
  prefixArgs: readonly string[],
  cwd?: string
): Promise<string | null> {
  if (!isAbsolute(program)) {
    return null
  }
  const programIdentity = await statFileIdentity(program)
  if (!programIdentity) {
    return null
  }
  const parts = [programIdentity]
  for (const arg of prefixArgs) {
    if (!arg || arg.startsWith('-')) {
      continue
    }
    const candidate = isAbsolute(arg) ? arg : cwd ? resolve(cwd, arg) : null
    if (!candidate) {
      continue
    }
    const argIdentity = await statFileIdentity(candidate)
    if (argIdentity) {
      parts.push(argIdentity)
    }
  }
  return parts.join('\0')
}

function warnRefused(program: string, why: string, output = ''): void {
  const said = output.trim().replace(/\s+/g, ' ').slice(0, 200)
  console.warn(`[agent-cli-version] ${program} --version: ${why}${said ? `: ${said}` : ''}`)
}

/** Unknown versions permit launch; missing means the program never started. */
export type AgentCliVersionCheck =
  | { status: 'ready'; version: string }
  | { status: 'tooOld'; version: string; minimumVersion: string }
  | { status: 'unknown' | 'missing'; version: null }

export type AgentCliVersionInput = Pick<ProcessSpec, 'program' | 'cwd' | 'env'> & {
  operation?: StructuredAgentResolutionOperation
  timeoutMs?: number | null
  prefixArgs?: readonly string[]
}

export type AgentCliVersionReader = (
  input: AgentCliVersionInput
) => Promise<{ version: string | null; started?: false }>

export async function checkAgentCliVersion(
  input: AgentCliVersionInput,
  minimumVersions: readonly string[],
  read: AgentCliVersionReader = readAgentCliVersion
): Promise<AgentCliVersionCheck> {
  const { version, started } = await read(input)
  if (version === null) {
    return { status: started === false ? 'missing' : 'unknown', version: null }
  }
  const minimumVersion = agentCliMinimumVersion(version, minimumVersions)
  if (minimumVersion !== null && compareAppVersions(version, minimumVersion) < 0) {
    warnRefused(input.program, `${version} is older than ${minimumVersion}`)
    return { status: 'tooOld', version, minimumVersion }
  }
  console.info(`[agent-cli-version] ${input.program} --version: ${version} is supported`)
  return { status: 'ready', version }
}

export function launchableRelease(check: AgentCliVersionCheck): boolean {
  return check.status === 'ready' || check.status === 'unknown'
}

export async function readAgentCliVersion(
  input: AgentCliVersionInput,
  parseVersion: typeof parseCliVersion = parseCliVersion
): Promise<{ version: string | null; started?: false }> {
  const { prefixArgs = [], operation, timeoutMs = 5_000, ...launch } = input
  assertStructuredAgentResolutionCurrent(operation)
  const useCache = parseVersion === parseCliVersion
  const cacheKey = useCache ? cliVersionCacheKey(launch.program, prefixArgs) : null
  const stamp = useCache ? await statExecutableStamp(launch.program, prefixArgs, launch.cwd) : null
  if (cacheKey && stamp) {
    const cached = cliVersionCache.get(cacheKey)
    if (cached && cached.stamp === stamp) {
      return { version: cached.version }
    }
  }
  let result
  try {
    result = await runProcess({
      ...launch,
      args: [...prefixArgs, '--version'],
      terminationBarrier: true,
      signal: operation?.signal,
      timeoutMs:
        timeoutMs === null
          ? null
          : Math.max(
              1,
              Math.min(
                timeoutMs,
                operation?.deadline === undefined ? Infinity : operation.deadline - Date.now()
              )
            ),
      maxOutputBytes: 4_096,
      killOnOutputLimit: true
    })
  } catch (error) {
    assertStructuredAgentResolutionCurrent(operation)
    warnRefused(input.program, `did not start (${String(error)})`)
    return { version: null, started: false }
  }
  assertStructuredAgentResolutionCurrent(operation)
  const output = `${result.stdout}\n${result.stderr}`
  if (result.timedOut || result.outputTruncated || result.code !== 0) {
    const why = result.timedOut
      ? 'timed out'
      : result.outputTruncated
        ? 'printed too much'
        : `exited ${result.code ?? result.signal}`
    warnRefused(input.program, why, output)
    return { version: null }
  }
  const version = parseVersion(output)
  if (version === null) {
    warnRefused(input.program, 'printed no version', output)
    return { version: null }
  }
  if (cacheKey && stamp) {
    if (cliVersionCache.size >= MAX_CLI_VERSION_CACHE_ENTRIES) {
      const oldestKey = cliVersionCache.keys().next().value
      if (oldestKey !== undefined) {
        cliVersionCache.delete(oldestKey)
      }
    }
    cliVersionCache.set(cacheKey, { stamp, version })
  }
  return { version }
}
