import { probeWorktreePathsViaRust } from './rust-workspace-catalog-client'

export const LOCAL_WORKTREE_PATH_PROBE_TIMEOUT_MS = 2_000

type LocalWorktreePathPresence = 'directory' | 'other' | 'missing' | 'unknown'

/** A non-absence filesystem error cannot prove a native-local worktree disappeared. */
export function localWorktreePathExistsOrIsUnverifiable(
  pathValue: string,
  options: { signal?: AbortSignal } = {}
): Promise<boolean> {
  return localWorktreePathPresence(pathValue, options).then((presence) => presence !== 'missing')
}

export async function localWorktreePathPresence(
  pathValue: string,
  options: { signal?: AbortSignal } = {}
): Promise<LocalWorktreePathPresence> {
  if (options.signal?.aborted) {
    return 'unknown'
  }
  const results = await probeWorktreePathsViaRust(
    [pathValue],
    LOCAL_WORKTREE_PATH_PROBE_TIMEOUT_MS,
    options.signal
  )
  return results[pathValue] ?? 'unknown'
}

export async function localWorktreePathsExistOrAreUnverifiable(
  pathValues: readonly string[],
  options: { signal?: AbortSignal } = {}
): Promise<ReadonlyMap<string, boolean>> {
  const uniquePaths = [...new Set(pathValues)]
  if (uniquePaths.length === 0) {
    return new Map()
  }
  if (options.signal?.aborted) {
    return new Map(uniquePaths.map((pathValue) => [pathValue, true]))
  }
  const results = await probeWorktreePathsViaRust(
    uniquePaths,
    LOCAL_WORKTREE_PATH_PROBE_TIMEOUT_MS,
    options.signal
  )
  return new Map(
    uniquePaths.map((pathValue) => [pathValue, (results[pathValue] ?? 'unknown') !== 'missing'])
  )
}
