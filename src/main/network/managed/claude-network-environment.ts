import { constants } from 'node:fs'
import { open, readdir, type FileHandle } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import {
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { captureProxyEnvironmentForChannel } from './capture-proxy-environment'
import {
  assertClaudeStrictProxy,
  ensureCaptureProxyEndpoint,
  managedClaudeProxy
} from './network-desktop'
import { CAPTURE_PROXY_NO_PROXY } from '../../../shared/network/network-proxy'
import { isNetworkProxyEnvKey, managedProxyEnvironment } from './proxy-environment'
import {
  applyClaudeProcessGuardEnvironment,
  CLAUDE_PROCESS_GUARD_TELEMETRY_ENV,
  type ClaudeProcessGuardEgress,
  type ClaudeProcessGuardOptions
} from './claude-process-guard'

export {
  applyClaudeProcessGuardEnvironment,
  CLAUDE_PROCESS_GUARD_TELEMETRY_ENV,
  type ClaudeProcessGuardEgress,
  type ClaudeProcessGuardOptions
}

const MAX_SETTINGS_BYTES = 1024 * 1024
const MAX_MANAGED_SETTINGS_FILES = 100
type ClaudeNetworkLaunch = {
  cwd?: string
  remote?: boolean
  args?: readonly string[]
  terminalCommand?: string
  terminalShell?: AgentStartupShell
  settings?: unknown
}

type ClaudeSettingsSource = 'user' | 'project' | 'managed' | 'flag'
type ClaudeSettingsAudit = (
  settings: Record<string, unknown>,
  env: Record<string, unknown>,
  source: ClaudeSettingsSource
) => void

/** Auth/account routing runs first, so network policy checks the configuration Claude will actually use. */
export async function managedClaudeEnvironment<T extends NodeJS.ProcessEnv>(
  parent: T,
  launch: ClaudeNetworkLaunch = {}
): Promise<T> {
  assertClaudeStrictProxy()
  const proxy = managedClaudeProxy()
  if (!proxy) {
    if (launch.remote) {
      return parent
    }
    const capture = captureProxyEnvironmentForChannel(parent, 'claude')
    if (capture) {
      return applyClaudeProcessGuardEnvironment(capture)
    }
    const endpoint = await ensureCaptureProxyEndpoint('claude')
    const base = endpoint
      ? managedProxyEnvironment(parent, endpoint, CAPTURE_PROXY_NO_PROXY)
      : parent
    return applyClaudeProcessGuardEnvironment(base)
  }
  if (launch.remote) {
    throw new Error(
      'This Claude launch runs on a different host. The desktop Claude proxy cannot be applied there.'
    )
  }
  if (proxy.strict) {
    await assertClaudeSettingsUseProtectedProxy(parent, launch)
  }
  return applyClaudeProcessGuardEnvironment(managedProxyEnvironment(parent, proxy.endpoint))
}

export async function assertClaudeSettingsUseProtectedProxy(
  env: NodeJS.ProcessEnv,
  launch: ClaudeNetworkLaunch
): Promise<void> {
  await auditClaudeLaunchSettings(
    env,
    launch,
    (_settings, configuredEnv) => {
      if (Object.keys(configuredEnv).some(isNetworkProxyEnvKey)) {
        throw settingsOverrideError()
      }
    },
    isNetworkProxyEnvKey
  )
}

export async function auditClaudeLaunchSettings(
  env: NodeJS.ProcessEnv,
  launch: ClaudeNetworkLaunch,
  audit: ClaudeSettingsAudit,
  isOverrideKey?: (key: string) => boolean
): Promise<void> {
  const cwd = launch.cwd ?? process.cwd()
  const home = env.HOME || env.USERPROFILE || homedir()
  const configDir = resolve(cwd, env.CLAUDE_CONFIG_DIR || join(home, '.claude'))
  const paths = new Map<string, ClaudeSettingsSource>([
    [join(configDir, 'settings.json'), 'user'],
    [join(configDir, 'settings.local.json'), 'user']
  ])
  for (let folder = resolve(cwd); folder !== resolve(home); folder = dirname(folder)) {
    paths.set(join(folder, '.claude', 'settings.json'), 'project')
    paths.set(join(folder, '.claude', 'settings.local.json'), 'project')
    if (folder === dirname(folder)) {
      break
    }
  }
  paths.set(join(home, '.claude', 'managed-settings.json'), 'managed')
  const systemDir =
    process.platform === 'darwin'
      ? '/Library/Application Support/ClaudeCode'
      : process.platform === 'linux'
        ? '/etc/claude-code'
        : join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode')
  paths.set(join(systemDir, 'managed-settings.json'), 'managed')
  for (const path of await managedSettingsFiles(join(systemDir, 'managed-settings.d'))) {
    paths.set(path, 'managed')
  }
  for (const [path, source] of paths) {
    checkSettings(await readSettingsFile(path, true), audit, source)
  }
  if (typeof launch.settings === 'string') {
    await checkSettingsArgument(launch.settings, cwd, audit)
  } else {
    checkSettings(launch.settings, audit, 'flag')
  }
  const command =
    launch.terminalCommand &&
    tokenizeStartupCommand(launch.terminalCommand, launch.terminalShell ?? 'posix')
  if (command && !command.ok) {
    throw new Error('Claude terminal arguments could not be checked for proxy overrides.')
  }
  const args = launch.args ?? (command ? command.tokens : [])
  if (command) {
    for (const argument of command.tokens) {
      const assignment = /^([a-z_][a-z0-9_]*)=/i.exec(argument)
      if (!assignment?.[1]) {
        break
      }
      if (isOverrideKey?.(assignment[1])) {
        throw settingsOverrideError()
      }
    }
  }
  for (const [index, argument] of args.entries()) {
    if (argument === '--') {
      break
    }
    if (argument === '--settings' && args[index + 1]) {
      await checkSettingsArgument(args[index + 1]!, cwd, audit)
    }
    if (argument.startsWith('--settings=')) {
      await checkSettingsArgument(argument.slice('--settings='.length), cwd, audit)
    }
  }
}

async function managedSettingsFiles(directory: string): Promise<string[]> {
  let names: string[]
  try {
    names = (await readdir(directory)).filter((name) => name.endsWith('.json'))
  } catch (error) {
    if (errnoCodeOrUnknown(error) === 'ENOENT') {
      return []
    }
    throw settingsError()
  }
  if (names.length > MAX_MANAGED_SETTINGS_FILES) {
    throw settingsError()
  }
  return names.map((name) => join(directory, name))
}

async function checkSettingsArgument(
  raw: string,
  cwd: string,
  audit: ClaudeSettingsAudit
): Promise<void> {
  checkSettings(await readClaudeLaunchSettings(raw, cwd), audit, 'flag')
}

export async function readClaudeLaunchSettings(
  raw: string,
  cwd: string
): Promise<Record<string, unknown>> {
  const settings = raw.trimStart().startsWith('{')
    ? parseSettings(raw)
    : await readSettingsFile(resolve(cwd, raw), false)
  if (!isSettingsObject(settings)) {
    throw settingsError()
  }
  return settings
}

async function readSettingsFile(path: string, optional: boolean): Promise<unknown> {
  let descriptor: FileHandle
  try {
    descriptor = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  } catch (error) {
    if (optional && errnoCodeOrUnknown(error) === 'ENOENT') {
      return undefined
    }
    throw settingsError()
  }
  try {
    const info = await descriptor.stat()
    if (!info.isFile() || info.size > MAX_SETTINGS_BYTES) {
      throw settingsError()
    }
    const buffer = Buffer.alloc(info.size + 1)
    const { bytesRead: size } = await descriptor.read(buffer, 0, buffer.length, 0)
    if (size !== info.size) {
      throw settingsError()
    }
    return parseSettings(buffer.toString('utf8', 0, size))
  } finally {
    await descriptor.close()
  }
}

function parseSettings(raw: string): unknown {
  if (Buffer.byteLength(raw) > MAX_SETTINGS_BYTES) {
    throw settingsError()
  }
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    throw settingsError()
  }
}

function isSettingsObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkSettings(
  settings: unknown,
  audit: ClaudeSettingsAudit,
  source: ClaudeSettingsSource
): void {
  if (settings === undefined) {
    return
  }
  if (!isSettingsObject(settings)) {
    throw settingsError()
  }
  const env = Object.hasOwn(settings, 'env') ? settings.env : {}
  if (!isSettingsObject(env)) {
    throw settingsError()
  }
  audit(settings, env, source)
}

function settingsError(): Error {
  return new Error('Claude launch settings could not be checked for overrides.')
}

function settingsOverrideError(): Error {
  return new Error(
    'Claude launch configuration contains a proxy override. Remove it to launch Claude with strict protection.'
  )
}
