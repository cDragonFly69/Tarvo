import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { rm } from '../../../filesystem/asar-transparent-fs'
import { getRustProcessHostClient } from '../../../rust-runtime/rust-process-host-client'
import { MAC_TERMINAL_HOST_BUNDLE } from './macos-daemon-bundle'

const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'
let collectionInFlight: Promise<void> | null = null

/** Delete only after a complete lsof scan reports no users. */
export async function retireUnusedMacDaemonCopy(directory: string): Promise<void> {
  try {
    const probe = await getRustProcessHostClient().probeLsofDirectory(directory, 5_000)
    if (!probe.unused) {
      return
    }
    // Old copies retain their original bundle name when the helper is renamed.
    const parent = join(directory, 'app.noindex')
    const bundles = await readdir(parent).catch(() => [])
    for (const bundle of bundles) {
      if (
        bundle !== MAC_TERMINAL_HOST_BUNDLE &&
        bundle !== 'Tavro Agents.app' &&
        bundle !== 'Tavro Terminal Host.app'
      ) {
        continue
      }
      await runProcess({
        program: LSREGISTER,
        args: ['-u', join(parent, bundle)],
        timeoutMs: 5_000,
        maxOutputBytes: 8192
      }).catch(() => {})
    }
    await rm(directory, { recursive: true, force: true })
  } catch {
    // Retain code when its use cannot be verified.
  }
}

async function collect(root: string, current: string): Promise<void> {
  const names = await readdir(root).catch(() => [])
  for (const name of names) {
    const directory = join(root, name)
    // This process may still be copying its own staging directories.
    if (directory !== current && !name.includes(`.staging-${process.pid}-`)) {
      await retireUnusedMacDaemonCopy(directory)
    }
  }
}

/** Coalesce background collection across simultaneous terminal launches. */
export function retireOtherMacDaemonCopies(root: string, current: string): Promise<void> {
  collectionInFlight ??= collect(root, current).finally(() => {
    collectionInFlight = null
  })
  return collectionInFlight
}
