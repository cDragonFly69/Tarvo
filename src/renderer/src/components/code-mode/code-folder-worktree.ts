import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import type { Worktree } from '../../../../shared/worktree/types'

type FolderCandidate = Pick<Worktree, 'path' | 'hostId' | 'isArchived' | 'isMainWorktree'>

export function selectCodeFolderWorktree<T extends FolderCandidate>(
  rows: readonly T[],
  selectedPath: string,
  folder: boolean
): T | undefined {
  const key = normalizeRuntimePathForComparison(selectedPath)
  return rows.find(
    (row) =>
      row.hostId === 'local' &&
      !row.isArchived &&
      (!folder || row.isMainWorktree) &&
      normalizeRuntimePathForComparison(row.path) === key
  )
}
