import React from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

type FileExplorerHiddenEntriesRowProps = {
  count: number
  expanded: boolean
  onToggle: () => void
}

/** Quiet footer row that folds root dotfiles and git-ignored entries out of the first screen. */
export function FileExplorerHiddenEntriesRow({
  count,
  expanded,
  onToggle
}: FileExplorerHiddenEntriesRowProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      data-file-explorer-hidden-entries-toggle=""
      aria-expanded={expanded}
      className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1.5 text-left text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      onClick={onToggle}
    >
      <ChevronRight
        className={cn('size-3 shrink-0 transition-transform', expanded && 'rotate-90')}
      />
      <span className="truncate">
        {t('fileExplorer.root.hiddenEntries', 'Hidden files and folders ({{total}})', {
          total: count
        })}
      </span>
    </button>
  )
}
