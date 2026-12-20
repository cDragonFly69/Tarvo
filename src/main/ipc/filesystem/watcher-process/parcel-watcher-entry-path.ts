import { WatcherProcessFailure } from './parcel-watcher-process-failure'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { hasAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import {
  resolveRustRuntimePath,
  rustRuntimeBinaryName
} from '../../../rust-runtime/rust-runtime-path'

export function watcherProcessEntryExists(entryPath: string, throwOnMissing = false): boolean {
  try {
    if (statSync(entryPath).isFile()) {
      if (process.platform === 'win32') {
        return true
      }
      accessSync(entryPath, constants.X_OK)
      return true
    }
  } catch {
    // Fall through to the explicit missing-binary refusal below.
  }
  if (throwOnMissing) {
    throw new WatcherProcessFailure(
      `Rust watcher binary is missing: ${entryPath}`,
      'supervisor',
      'entry_missing'
    )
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
