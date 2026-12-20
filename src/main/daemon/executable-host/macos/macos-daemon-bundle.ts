import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, copyFile, mkdtemp, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { rm } from '../../../filesystem/asar-transparent-fs'
import { ensurePrivateDir } from '../../endpoint/publication/daemon-private-file-modes'
import { resolveRustTerminalDaemonExecutable } from '../../launch/rust-daemon-host'

/** Keep legacy bundle names for service retirement metadata and prior copies. */
export const MAC_TERMINAL_HOST_BUNDLE = 'Tavro Agents.app'
export const MAC_DAEMON_COPY_PREFIX = 'terminal-host-'

export type MacDaemonBundle = {
  directory: string
  execPath: string
}

/** Keep signed copies outside paths replaced by the updater. */
export function getMacDaemonBundleRoot(userDataPath: string): string {
  return join(userDataPath, 'daemon-host', 'macos')
}

/** Materialize an immutable hash-named copy of the pure Rust daemon binary for launchd. */
export async function materializeMacDaemonBundle(
  root: string,
  signal: AbortSignal
): Promise<MacDaemonBundle> {
  signal.throwIfAborted()
  const source = await resolveRustTerminalDaemonExecutable()
  const hash = createHash('sha256')
    .update(await readFile(source, { signal }))
    .digest('hex')
  const name = `${MAC_DAEMON_COPY_PREFIX}${hash}`
  const directory = join(root, name)
  const execPath = join(directory, 'tavro-rust')
  // Only complete copies are published under this directory name.
  if (existsSync(execPath)) {
    return { directory, execPath }
  }
  ensurePrivateDir(root)
  // The PID keeps our collector from deleting an in-progress staging copy.
  const staging = await mkdtemp(join(root, `${name}.staging-${process.pid}-`))
  try {
    signal.throwIfAborted()
    const stagedExec = join(staging, 'tavro-rust')
    await copyFile(source, stagedExec)
    await chmod(stagedExec, 0o755)
    await rename(staging, directory).catch((error: unknown) => {
      // A competing publisher copied the same binary before publishing.
      if (!existsSync(execPath)) {
        throw error
      }
    })
    return { directory, execPath }
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}
