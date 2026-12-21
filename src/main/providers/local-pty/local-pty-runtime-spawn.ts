import { shieldContext, shieldPty } from '../../security/shield/shield-context'
import { assertWslDistroAllowed } from '@tavro/process-host/wsl-distro-allowlist'
import {
  spawnShellWithFallback,
  type ShellSpawnParams,
  type ShellSpawnResult
} from './local-pty-executable-spawn'
import { reportNodePtyLoadFailure } from '../pty/node-pty-load-failure'

type LocalPtySpawn = (
  params: Omit<ShellSpawnParams, 'ptySpawn'> & { signal?: AbortSignal }
) => ShellSpawnResult | Promise<ShellSpawnResult>

/** Degraded daemon routing loads node-pty lazily, as the daemon does. */
export async function loadLocalPtyRuntimeSpawn(): Promise<LocalPtySpawn> {
  const pty = await import('node-pty').catch((error: unknown) => {
    reportNodePtyLoadFailure(error)
    throw error
  })
  const ptySpawn: typeof pty.spawn = (file, args, options) => {
    assertWslDistroAllowed(file, args)
    if (!shieldContext.getStore()) {
      return pty.spawn(file, args, options)
    }
    if (typeof args === 'string') {
      throw new Error('Shield requires an argument vector')
    }
    const wrapped = shieldPty(file, args ?? [], options?.env ?? process.env)
    return pty.spawn(wrapped.file, wrapped.args, { ...options, env: wrapped.env })
  }
  return (params) => spawnShellWithFallback({ ...params, ptySpawn })
}
