// Resolve macOS CuaDriver.app's embedded CLI when bare `cua-driver` is not on PATH.
import { constants as fsConstants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const BARE_CUA_DRIVER = 'cua-driver'
const MACOS_CUA_DRIVER_APP_SUBPATH = join('CuaDriver.app', 'Contents', 'MacOS', 'cua-driver')

export type CuaDriverResolutionOptions = {
  platform?: NodeJS.Platform
  homeDir?: string
  appBundlePaths?: readonly string[]
  env?: NodeJS.ProcessEnv
}

export function isBareCuaDriverCommand(command: string): boolean {
  return command.trim() === BARE_CUA_DRIVER
}

export function macosCuaDriverCandidatePaths(
  options: Pick<CuaDriverResolutionOptions, 'homeDir' | 'appBundlePaths'> = {}
): string[] {
  if (options.appBundlePaths) {
    return [...options.appBundlePaths]
  }
  const home = options.homeDir ?? homedir()
  return [
    join('/Applications', MACOS_CUA_DRIVER_APP_SUBPATH),
    join(home, 'Applications', MACOS_CUA_DRIVER_APP_SUBPATH)
  ]
}

async function isExecutableFile(candidate: string): Promise<boolean> {
  try {
    const info = await stat(candidate)
    if (!info.isFile()) {
      return false
    }
    await access(candidate, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Resolves bare `cua-driver` to an installed macOS CuaDriver.app binary if present. */
export async function resolveInstalledCuaDriverBinary(
  command: string,
  options: CuaDriverResolutionOptions = {}
): Promise<string | null> {
  if ((options.platform ?? process.platform) !== 'darwin' || !isBareCuaDriverCommand(command)) {
    return null
  }
  for (const candidate of macosCuaDriverCandidatePaths(options)) {
    if (await isExecutableFile(candidate)) {
      return candidate
    }
  }
  return null
}

async function isBareCommandOnPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Promise<boolean> {
  const pathValue = env.PATH ?? env.Path ?? ''
  if (!pathValue) {
    return false
  }
  const sep = platform === 'win32' ? ';' : ':'
  for (const rawDir of pathValue.split(sep)) {
    const dir = rawDir.trim()
    if (!dir) {
      continue
    }
    if (await isExecutableFile(join(dir, command))) {
      return true
    }
  }
  return false
}

/** Returns the installed macOS CuaDriver.app executable when bare `cua-driver` is not on PATH. */
export async function resolveCuaDriverCommand(
  command: string,
  options: CuaDriverResolutionOptions = {}
): Promise<string> {
  const platform = options.platform ?? process.platform
  if (platform !== 'darwin' || !isBareCuaDriverCommand(command)) {
    return command
  }
  if (await isBareCommandOnPath(BARE_CUA_DRIVER, options.env, platform)) {
    return command
  }
  return (await resolveInstalledCuaDriverBinary(command, options)) ?? command
}
