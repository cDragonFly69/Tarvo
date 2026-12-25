import { gitPipelineDiffCells } from './git-pipeline-diff-bar'

const CELL_CLASS = {
  add: 'bg-emerald-500',
  del: 'bg-red-500',
  none: 'bg-muted-foreground/25'
} as const

export function GitPipelineDiffBar({
  insertions,
  deletions
}: {
  insertions: number
  deletions: number
}): React.JSX.Element {
  const cells = gitPipelineDiffCells(insertions, deletions)
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden="true">
      {cells.map((cell, index) => (
        <span
          key={`${cell}-${index}`}
          data-diff-cell={cell}
          className={`h-2 w-1 rounded-[1px] ${CELL_CLASS[cell]}`}
        />
      ))}
    </span>
  )
}
