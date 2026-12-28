import React from 'react'
import { Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

type FileExplorerNameFilterProps = {
  query: string
  scopeLabel?: string
  loading?: boolean
  onQueryChange: (value: string) => void
  onClear: () => void
}

export function FileExplorerNameFilter({
  query,
  scopeLabel,
  loading = false,
  onQueryChange,
  onClear
}: FileExplorerNameFilterProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex items-center gap-1">
      <input
        type="text"
        data-explorer-query-input="files"
        className="min-w-0 flex-1 bg-transparent text-settings-detail text-foreground outline-none placeholder:text-muted-foreground"
        aria-label={t(
          'auto.components.right.sidebar.FileExplorerNameFilter.26fb73c6e3',
          'Find files'
        )}
        placeholder={
          scopeLabel
            ? t('fileExplorer.root.findInFolder', 'Find in {{path}}', { path: scopeLabel })
            : t('fileExplorer.filterPlaceholder', 'Filter file names…')
        }
        value={query}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        spellCheck={false}
      />
      {loading ? <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" /> : null}
      {query ? (
        <Button
          type="button"
          variant="ghost-muted"
          size="icon-xs"
          className="size-6 [--icon-control-target:1.5rem]"
          aria-label={t(
            'auto.components.right.sidebar.FileExplorerNameFilter.4d5a6b2a49',
            'Clear file filter'
          )}
          onClick={onClear}
        >
          <X className="size-3" />
        </Button>
      ) : null}
    </div>
  )
}
