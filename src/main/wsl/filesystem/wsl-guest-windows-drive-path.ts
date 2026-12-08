// WSL-host tavrod must ignore Windows CLI shims; identify mounts by type because the automount root is configurable.
import { existsSync, readFileSync } from 'node:fs'
import { access, readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { resolveCliCommand } from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import { resolveCliCommandAsync } from '../../../shared/shell/command-resolution/node-cli-command-async-resolution'

const WINDOWS_DRIVE_MOUNT_TYPES = new Set(['drvfs', '9p', 'virtiofs'])

import { TAVROD_WSL_HOST_ENV } from '../../../shared/remote-runtime/serve-supervisor/tavrod-server-launch-env'

let cachedGuestMounts: readonly string[] | null = null

// The Windows-copy check stats every drive-mounted PATH entry (~50 ms cold); reuse a recent verdict.
const WINDOWS_COPY_VERDICT_TTL_MS = 30_000
// Launch envs can vary PATH; bound what a long-lived host keeps.
const WINDOWS_COPY_VERDICT_LIMIT = 32
type WindowsCopyVerdict = { windowsOnly: boolean; checkedAt: number }
type CommandOptions = NonNullable<Parameters<typeof resolveCliCommand>[1]>
type CommandResolver = (command: string, options: CommandOptions) => string | Promise<string>
const windowsCopyVerdicts = new WeakMap<CommandResolver, Map<string, WindowsCopyVerdict>>()

function hasWslGuestEnvironment(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.WSL_DISTRO_NAME?.trim() || env.WSL_INTEROP?.trim())
}

export function isWslGuestProcess(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  interopRegistered: () => boolean = () => existsSync('/proc/sys/fs/binfmt_misc/WSLInterop')
): boolean {
  if (platform !== 'linux') {
    return false
  }
  return hasWslGuestEnvironment(env) || interopRegistered()
}

export function isWslHostTavrodProcess(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  interopRegistered?: () => boolean
): boolean {
  return env[TAVROD_WSL_HOST_ENV] === '1' && isWslGuestProcess(env, platform, interopRegistered)
}

/** Decode /proc/mounts octal escapes, including whitespace and backslashes. */
function decodeMountField(field: string): string {
  return field.replace(/\\([0-7]{3})/g, (_match, octal: string) =>
    String.fromCharCode(Number.parseInt(octal, 8))
  )
}

export function parseWindowsDriveMountPoints(procMounts: string): string[] {
  const mounts: string[] = []
  for (const line of procMounts.split('\n')) {
    const [, mountPoint, type] = line.trim().split(/\s+/)
    const decoded = mountPoint ? decodeMountField(mountPoint).replace(/\/+$/, '') : ''
    // Root would match every PATH entry and cannot be a Windows drive mount.
    if (decoded && type && WINDOWS_DRIVE_MOUNT_TYPES.has(type)) {
      mounts.push(decoded)
    }
  }
  return mounts
}

export function isUnderWindowsDriveMount(dir: string, mounts: readonly string[]): boolean {
  return mounts.some((mount) => dir === mount || dir.startsWith(`${mount}/`))
}

export function withoutWindowsDriveMountDirs(pathValue: string, mounts: readonly string[]): string {
  if (mounts.length === 0) {
    return pathValue
  }
  return pathValue
    .split(':')
    .filter((dir) => !isUnderWindowsDriveMount(dir.replace(/\/+$/, ''), mounts))
    .join(':')
}

export function readGuestWindowsDriveMounts(): readonly string[] {
  if (cachedGuestMounts) {
    return cachedGuestMounts
  }
  let mounts: string[] = []
  if (isWslHostTavrodProcess()) {
    try {
      mounts = parseWindowsDriveMountPoints(readFileSync('/proc/mounts', 'utf8'))
    } catch {
      // Unreadable: keep PATH as is rather than guess which entries are Windows drives.
    }
  }
  cachedGuestMounts = mounts
  return mounts
}

export async function readGuestWindowsDriveMountsAsync(): Promise<readonly string[]> {
  if (cachedGuestMounts) {
    return cachedGuestMounts
  }
  const isWslHost =
    process.platform === 'linux' &&
    process.env[TAVROD_WSL_HOST_ENV] === '1' &&
    (hasWslGuestEnvironment(process.env) ||
      (await access('/proc/sys/fs/binfmt_misc/WSLInterop').then(
        () => true,
        () => false
      )))
  let mounts: string[] = []
  if (isWslHost) {
    try {
      mounts = parseWindowsDriveMountPoints(await readFile('/proc/mounts', 'utf8'))
    } catch {
      // Match synchronous discovery: an unreadable mount table cannot prove a Windows-only copy.
    }
  }
  cachedGuestMounts = mounts
  return mounts
}

/** Keep CLI launches consistent with detection by removing Windows drive PATH entries only in WSL-host tavrod. */
export function guestNativePathEnv(
  pathEnv: string | null | undefined,
  mounts: readonly string[] = readGuestWindowsDriveMounts()
): string | null | undefined {
  return filterGuestNativePathEnv(pathEnv, mounts)
}

function filterGuestNativePathEnv(
  pathEnv: string | null | undefined,
  mounts: readonly string[]
): string | null | undefined {
  if (mounts.length === 0) {
    return pathEnv
  }
  const value = pathEnv ?? process.env.PATH ?? null
  return value === null ? null : withoutWindowsDriveMountDirs(value, mounts)
}

/** A one-shot agent child's env on a WSL-host tavrod: its PATH lookup can't reach a Windows shim. */
export function guestNativeSpawnEnv(
  env: NodeJS.ProcessEnv,
  mounts: readonly string[] = readGuestWindowsDriveMounts()
): NodeJS.ProcessEnv {
  if (mounts.length === 0) {
    return env
  }
  const pathEnv = guestNativePathEnv(env.PATH ?? null, mounts)
  return pathEnv === null || pathEnv === undefined ? env : { ...env, PATH: pathEnv }
}

/**
 * Resolve an agent program as a WSL-host tavrod must: never a Windows-drive copy. `null` means only a
 * Windows copy exists; a bare name would reach it through the spawn's own PATH lookup.
 */
export function resolveGuestNativeProgram(
  command: string,
  options: CommandOptions,
  resolve: typeof resolveCliCommand = resolveCliCommand,
  mounts: readonly string[] = readGuestWindowsDriveMounts()
): string | null {
  const lookup = guestNativeProgramLookup(command, options, resolve, mounts)
  let step = lookup.next()
  while (!step.done) {
    step = lookup.next(resolve(command, step.value))
  }
  return step.value
}

export async function resolveGuestNativeProgramAsync(
  command: string,
  options: CommandOptions,
  resolve: (command: string, options: CommandOptions) => Promise<string> = resolveCliCommandAsync,
  mounts?: readonly string[]
): Promise<string | null> {
  const lookup = guestNativeProgramLookup(
    command,
    options,
    resolve,
    mounts ?? (await readGuestWindowsDriveMountsAsync())
  )
  let step = lookup.next()
  while (!step.done) {
    step = lookup.next(await resolve(command, step.value))
  }
  return step.value
}

function* guestNativeProgramLookup(
  command: string,
  options: CommandOptions,
  resolver: CommandResolver,
  mounts: readonly string[]
): Generator<CommandOptions, string | null, string> {
  if (mounts.length === 0) {
    return yield options
  }
  const native = yield {
    ...options,
    pathEnv: filterGuestNativePathEnv(options.pathEnv, mounts)
  }
  if (isAbsolute(native)) {
    return native
  }
  const key = [
    command,
    options.pathEnv ?? process.env.PATH ?? '',
    options.homePath ?? '',
    options.platform ?? '',
    mounts.join(':')
  ].join('\0')
  let verdicts = windowsCopyVerdicts.get(resolver)
  if (!verdicts) {
    verdicts = new Map()
    windowsCopyVerdicts.set(resolver, verdicts)
  }
  const now = Date.now()
  const known = verdicts.get(key)
  if (known && now - known.checkedAt < WINDOWS_COPY_VERDICT_TTL_MS) {
    return known.windowsOnly ? null : native
  }
  const windowsOnly = isAbsolute(yield options)
  if (verdicts.size >= WINDOWS_COPY_VERDICT_LIMIT) {
    verdicts.clear()
  }
  verdicts.set(key, { windowsOnly, checkedAt: now })
  return windowsOnly ? null : native
}
