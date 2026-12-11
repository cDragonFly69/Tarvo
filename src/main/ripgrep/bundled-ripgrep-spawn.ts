import { wslAwareSpawn } from '../git/command-runner/host-routing/wsl-aware-spawn'
import {
  bundledRipgrepCommand,
  bundledRipgrepCommandAsync,
  bundledRipgrepWslSpawnOptions
} from './bundled-ripgrep-path'
import { RIPGREP_MISSING_CWD_EXIT_CODE } from '../../shared/ripgrep/ripgrep-process-availability'

type WslAwareSpawnOptions = Parameters<typeof wslAwareSpawn>[2]

export type BundledRipgrepSpawnOptions = Omit<
  WslAwareSpawnOptions,
  'wslDistro' | 'wslShellCommand' | 'useWslLoginShell'
> & {
  cwd: string
  /** Distro whose git options own this workspace; routes the spawn through wsl.exe. */
  wslDistro?: string
  /** Set when rg runs inside WSL, so it emits Linux paths the caller translates back. */
  wslDistroForOutput?: string
}

/** Centralize bundled rg spawning; bare names let Windows execute binaries from the workspace before PATH. */
export function spawnBundledRipgrep(
  args: string[],
  options: BundledRipgrepSpawnOptions
): ReturnType<typeof wslAwareSpawn> {
  const command = bundledRipgrepCommand({ wsl: Boolean(options.wslDistroForOutput) })
  return spawnResolvedBundledRipgrep(command, args, options)
}

export type PreparedBundledRipgrepSpawn = (args: string[]) => ReturnType<typeof wslAwareSpawn>

/** Resolve the trusted install asynchronously, then spawn synchronously so callers can attach error/close listeners immediately. */
export async function prepareBundledRipgrepSpawn(
  options: BundledRipgrepSpawnOptions,
  signal?: AbortSignal,
  onAbort?: (signal: AbortSignal) => Error
): Promise<PreparedBundledRipgrepSpawn> {
  const command = await bundledRipgrepCommandAsync({
    wsl: Boolean(options.wslDistroForOutput),
    signal,
    onAbort
  })
  return (args) => spawnResolvedBundledRipgrep(command, args, options)
}

function spawnResolvedBundledRipgrep(
  command: string,
  args: string[],
  options: BundledRipgrepSpawnOptions
): ReturnType<typeof wslAwareSpawn> {
  const { wslDistro, wslDistroForOutput, ...spawnOptions } = options
  return wslAwareSpawn(command, args, {
    ...spawnOptions,
    ...(wslDistro ? { wslDistro } : {}),
    // Shell cd failure is exit 1 like rg no-match; WSL needs a distinct cwd verdict.
    ...(wslDistro || wslDistroForOutput
      ? { cwdFailureExitCode: RIPGREP_MISSING_CWD_EXIT_CODE }
      : {}),
    ...(wslDistroForOutput ? bundledRipgrepWslSpawnOptions(command) : {})
  })
}
