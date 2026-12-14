import { join } from 'node:path'
import { runProcess, runProcessSync } from '@tavro/process-host'
import type { WslUncPathInfo } from '../../../shared/file-access/wsl-paths'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../../rust-runtime/rust-runtime-path'

const WSL_BRIDGE_TIMEOUT_MS = 10_000
const WSL_BRIDGE_MAX_OUTPUT_BYTES = 16 * 1024 * 1024

export class RustWslPathBridgeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RustWslPathBridgeError'
  }
}

function resolveRemoteRustExecutable(): string {
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

function invokeWslPathSync<T>(
  payload: Record<string, unknown>,
  executable = resolveRemoteRustExecutable()
): T {
  let result
  try {
    result = runProcessSync({
      program: executable,
      args: ['remote-wsl-path'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: WSL_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: WSL_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustWslPathBridgeError(
      `tavro-rust remote-wsl-path failed to launch (${executable}): ${detail}`
    )
  }

  if (result.timedOut) {
    throw new RustWslPathBridgeError('tavro-rust remote-wsl-path timed out')
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new RustWslPathBridgeError(
      stderr || `tavro-rust remote-wsl-path exited with status ${String(result.code)}`
    )
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust remote-wsl-path JSON matches T.
    return JSON.parse(stdout) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustWslPathBridgeError(`Invalid JSON from tavro-rust remote-wsl-path: ${detail}`)
  }
}

async function invokeWslPathAsync<T>(
  payload: Record<string, unknown>,
  executable = resolveRemoteRustExecutable()
): Promise<T> {
  let result
  try {
    result = await runProcess({
      program: executable,
      args: ['remote-wsl-path'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: WSL_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: WSL_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustWslPathBridgeError(
      `tavro-rust remote-wsl-path failed to launch (${executable}): ${detail}`
    )
  }

  if (result.timedOut) {
    throw new RustWslPathBridgeError('tavro-rust remote-wsl-path timed out')
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new RustWslPathBridgeError(
      stderr || `tavro-rust remote-wsl-path exited with status ${String(result.code)}`
    )
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust remote-wsl-path JSON matches T.
    return JSON.parse(stdout) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustWslPathBridgeError(`Invalid JSON from tavro-rust remote-wsl-path: ${detail}`)
  }
}

export function parseWslUncPathViaRust(path: string, executable?: string): WslUncPathInfo | null {
  const response = invokeWslPathSync<{ info: WslUncPathInfo | null }>(
    { op: 'parse_unc', path },
    executable
  )
  return response.info
}

export function wslUncDriveFsPathViaRust(
  path: string,
  platform: NodeJS.Platform = process.platform,
  executable?: string
): string | null {
  const response = invokeWslPathSync<{ drivePath: string | null }>(
    { op: 'unc_drive_fs_path', path, platform },
    executable
  )
  return response.drivePath
}

export async function remapDriveRealpathToUncViaRustAsync(
  originalUncPath: string,
  resolvedDrivePath: string,
  executable?: string
): Promise<string> {
  const response = await invokeWslPathAsync<{ remappedPath: string }>(
    { op: 'remap_drive_realpath', originalUncPath, resolvedDrivePath },
    executable
  )
  return response.remappedPath
}

export function isWslSharePathViaRust(path: string, executable?: string): boolean {
  const response = invokeWslPathSync<{ isShare: boolean }>({ op: 'is_wsl_share', path }, executable)
  return response.isShare
}

export function resolveWslRepoWorktreeBasePathViaRust(
  repoPath: string,
  basePath: string,
  executable?: string
): string {
  const response = invokeWslPathSync<{ resolvedPath: string }>(
    { op: 'resolve_worktree_base', repoPath, basePath },
    executable
  )
  return response.resolvedPath
}

export function foldWslUncPathCaseViaRust(path: string, executable?: string): string | null {
  const response = invokeWslPathSync<{ foldedPath: string | null }>(
    { op: 'fold_unc_case', path },
    executable
  )
  return response.foldedPath
}

export function uncRouteKeyViaRust(cwd: string, executable?: string): string | null {
  const response = invokeWslPathSync<{ routeKey: string | null }>(
    { op: 'unc_route_key', cwd },
    executable
  )
  return response.routeKey
}

export function parseWindowsDriveMountPointsViaRust(
  procMounts: string,
  executable?: string
): string[] {
  const response = invokeWslPathSync<{ mounts: string[] }>(
    { op: 'parse_drive_mounts', procMounts },
    executable
  )
  return response.mounts
}

export function withoutWindowsDriveMountDirsViaRust(
  pathValue: string,
  mounts: readonly string[],
  executable?: string
): string {
  const response = invokeWslPathSync<{ pathValue: string }>(
    { op: 'filter_path_env', pathValue, mounts },
    executable
  )
  return response.pathValue
}
