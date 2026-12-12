import { resolveWorktreeHostPath } from '../../../../shared/git/metadata/git-metadata-path'
import type { GitRuntimeOptions } from '../../command-runner/git-runtime-options'
import { waitForIndexLockReleaseViaRust } from '../../rust-git-runtime'

/** Defer status while Git rewrites the index (e.g. an agent mid-commit) so the read sees the settled result. */
export async function waitForIndexLockRelease(
  worktreePath: string,
  options: Pick<GitRuntimeOptions, 'wslDistro' | 'signal'>
): Promise<void> {
  if (options.signal?.aborted) {
    return
  }
  try {
    const hostWorktreePath = resolveWorktreeHostPath(worktreePath, options) ?? worktreePath
    await waitForIndexLockReleaseViaRust(hostWorktreePath, { signal: options.signal })
  } catch {
    // Deferral is an optimization; any probe failure reads status immediately.
  }
}
