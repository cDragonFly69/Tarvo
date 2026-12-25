export type GitPipelineDiffCell = 'add' | 'del' | 'none'

const CELLS = 5

/** Five cells: green for added lines, red for removed lines, muted when the file has no line counts. */
export function gitPipelineDiffCells(insertions: number, deletions: number): GitPipelineDiffCell[] {
  const added = Math.max(0, insertions)
  const removed = Math.max(0, deletions)
  const total = added + removed
  if (total <= 0) {
    return ['none', 'none', 'none', 'none', 'none']
  }
  if (added === 0) {
    return ['del', 'del', 'del', 'del', 'del']
  }
  if (removed === 0) {
    return ['add', 'add', 'add', 'add', 'add']
  }
  const raw = Math.round((added / total) * CELLS)
  const green = Math.min(CELLS - 1, Math.max(1, raw))
  return Array.from({ length: CELLS }, (_, index) => (index < green ? 'add' : 'del'))
}
