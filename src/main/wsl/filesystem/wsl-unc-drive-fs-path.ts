/**
 * WSL refuses Windows file access to its drive mounts over UNC: `\\wsl.localhost\<d>\mnt\c\x`
 * answers EPERM (WSL 2.7). The same folder opens through its drive path, `C:\x`.
 */
import { realpathWithoutArchiveLock } from '../../filesystem/asar-transparent-fs'
import {
  remapDriveRealpathToUncViaRustAsync,
  wslUncDriveFsPathViaRust
} from './rust-remote-wsl-bridge'

/** The drive path Windows opens for a UNC path into a distro's drive mount; null for any other. */
export function wslUncDriveFsPath(
  path: string,
  platform: NodeJS.Platform = process.platform
): string | null {
  if (platform !== 'win32') {
    return null
  }
  return wslUncDriveFsPathViaRust(path, platform)
}

/** The path to hand to fs: the drive path for a UNC drive-mount path, else `path` itself. */
export function windowsFsPath(path: string, platform: NodeJS.Platform = process.platform): string {
  return wslUncDriveFsPath(path, platform) ?? path
}

/**
 * realpath that resolves a UNC drive-mount path through its drive and answers in the caller's UNC
 * spelling, so allow-list checks against UNC roots are unchanged.
 */
export async function realpathAcrossWslDriveMount(
  path: string,
  deps: { realpath: (path: string) => Promise<string>; platform: NodeJS.Platform } = {
    realpath: realpathWithoutArchiveLock,
    platform: process.platform
  }
): Promise<string> {
  const drive = wslUncDriveFsPath(path, deps.platform)
  if (!drive) {
    return deps.realpath(path)
  }
  const real = await deps.realpath(drive)
  return remapDriveRealpathToUncViaRustAsync(path, real)
}
