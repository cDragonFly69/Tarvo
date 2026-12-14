import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { hasAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import {
  resolveRustRuntimePath,
  rustRuntimeBinaryName
} from '../../../rust-runtime/rust-runtime-path'

export function watcherProcessEntryExists(entryPath: string): boolean {
  try {
    if (existsSync(entryPath) && statSync(entryPath).isFile()) {
      if (process.platform === 'win32') {
        return true
      }
      accessSync(entryPath, constants.X_OK)
      return true
    }
  } catch {
    // Fall through to the explicit missing-binary refusal below.
  }
  console.error(
    `[parcel-watcher-process] Rust watcher binary not found at ${entryPath}; refusing fail-open`
  )
  return false
}

export function resolveWatcherProcessEntryPath(
  appPath: string,
  isPackaged: boolean,
  pathExists: (candidate: string) => boolean = existsSync
): string {
  const binary = rustRuntimeBinaryName()
  const basePath =
    isPackaged && appPath.includes('app.asar')
      ? appPath.replace('app.asar', 'app.asar.unpacked')
      : appPath
  const candidates =
    process.platform === 'darwin'
      ? [
          join(basePath, 'bin', binary),
          join(basePath, binary),
          join(basePath, '..', 'MacOS', binary)
        ]
      : [join(basePath, 'bin', binary), join(basePath, binary)]
  return candidates.find((candidate) => pathExists(candidate)) ?? candidates[0]
}

export function resolveWatcherProcessEntryPathWithoutApp(
  cwd: string,
  resourcesPath: string | undefined,
  pathExists: (candidate: string) => boolean = existsSync
): string {
  const binary = rustRuntimeBinaryName()
  if (resourcesPath) {
    const packaged =
      process.platform === 'darwin'
        ? join(resourcesPath, '..', 'MacOS', binary)
        : join(resourcesPath, 'bin', binary)
    if (pathExists(packaged)) {
      return packaged
    }
  }
  return resolveWatcherProcessEntryPath(cwd, false, pathExists)
}

export function getWatcherProcessEntryPath(): string {
  if (process.env.TAVRO_RUST_RUNTIME_PATH?.trim() || hasAppEnvironment()) {
    return resolveRustRuntimePath()
  }
  return join(
    process.cwd(),
    'native/tavro-rust/.build',
    `${process.platform}-${process.arch}`,
    rustRuntimeBinaryName()
  )
}
