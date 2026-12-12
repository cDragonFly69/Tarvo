import { stat } from 'node:fs/promises'
import { resolveWorktreeHostPath } from '../../../../shared/git/metadata/git-metadata-path'
import type { GitRuntimeOptions } from '../../command-runner/git-runtime-options'
import { readHostFilesStampViaRust, readWorktreeDiffStampViaRust } from '../../rust-git-runtime'

/** Stamp HEAD, index, routing metadata and working-file inputs without Git; null forbids caching. */
export type WorktreeDiffStamp = {
  /** Opaque; compare for equality only. */
  value: string
  /** Newest file timestamp any component reported, or -Infinity when every one was absent. */
  newestTimestampMs: number
  capturedAtMs: number
}

// Wait beyond FAT/exFAT's 2s timestamp bucket so another write cannot share a recent timestamp.
export const DIFF_STAMP_RACY_WRITE_MARGIN_MS = 2_000

const ABSENT: StampComponent = { text: '-', timestampMs: Number.NEGATIVE_INFINITY }

type StampComponent = { text: string; timestampMs: number }

export async function readFileStampComponent(filePath: string): Promise<StampComponent> {
  try {
    const stats = await stat(filePath)
    if (typeof stats.mtimeMs !== 'number' || !Number.isFinite(stats.mtimeMs)) {
      throw new Error('stat reported no usable timestamp')
    }
    return {
      text: `${stats.mtimeMs}:${stats.size}`,
      timestampMs: stats.mtimeMs
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return ABSENT
    }
    throw error
  }
}

/** Refuse stamps within the timestamp bucket; separately count future timestamps to expose host/guest clock skew. */
export function canProveUnchangedByStamp(stamp: WorktreeDiffStamp): boolean {
  return stamp.capturedAtMs - stamp.newestTimestampMs >= DIFF_STAMP_RACY_WRITE_MARGIN_MS
}

/** Future component timestamps cannot satisfy the cache's freshness margin. */
export function isDiffStampClockSkewed(stamp: WorktreeDiffStamp): boolean {
  return Number.isFinite(stamp.newestTimestampMs) && stamp.newestTimestampMs > stamp.capturedAtMs
}

/** Staged diffs compare HEAD/index only; omit working-tree inputs for those reads. */
export async function readWorktreeDiffStamp(
  worktreePath: string,
  filePath: string,
  includeWorkingTree: boolean,
  options: Pick<GitRuntimeOptions, 'wslDistro'> = {}
): Promise<WorktreeDiffStamp | null> {
  return readStamp(worktreePath, filePath, includeWorkingTree ? [filePath] : [], options)
}

/** Stamp one read spanning several working files, such as a whole-worktree numstat; host paths stamp settings files. */
export async function readWorktreePathsDiffStamp(
  worktreePath: string,
  filePaths: readonly string[],
  options: Pick<GitRuntimeOptions, 'wslDistro'> = {},
  hostFilePaths: readonly string[] = []
): Promise<WorktreeDiffStamp | null> {
  return readStamp(worktreePath, [filePaths, hostFilePaths], filePaths, options, hostFilePaths)
}

/** Stamp files by absolute host path (for example Git config); null when any cannot be stamped. */
export async function readHostFilesStamp(
  filePaths: readonly string[]
): Promise<WorktreeDiffStamp | null> {
  try {
    return await readHostFilesStampViaRust(filePaths)
  } catch {
    return null
  }
}

async function readStamp(
  worktreePath: string,
  readIdentity: unknown,
  workingTreePaths: readonly string[],
  options: Pick<GitRuntimeOptions, 'wslDistro'>,
  hostFilePaths: readonly string[] = []
): Promise<WorktreeDiffStamp | null> {
  try {
    // Git can run in the distro against a raw Linux worktree path while Node stats it through Win32.
    const hostWorktreePath = resolveWorktreeHostPath(worktreePath, options)
    if (!hostWorktreePath) {
      return null
    }
    return await readWorktreeDiffStampViaRust({
      worktreePath,
      hostWorktreePath,
      readIdentity,
      workingTreePaths,
      hostFilePaths
    })
  } catch {
    return null
  }
}
