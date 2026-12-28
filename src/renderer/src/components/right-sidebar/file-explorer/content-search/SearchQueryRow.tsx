import { ImeInput } from '@/lib/text-input/ime/ime-text-field'
import React from 'react'
import { X, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

export type SearchQueryRowProps = {
  inputRef: React.Ref<HTMLInputElement>
  query: string
  loading: boolean
  onQueryChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  onKeyDown: (e: React.KeyboardEvent) => void
  onClearSearch: () => void
}

export function SearchQueryRow({
  inputRef,
  query,
  loading,
  onQueryChange,
  onKeyDown,
  onClearSearch
}: SearchQueryRowProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex items-center gap-1">
      <ImeInput
        ref={inputRef}
        type="text"
        data-file-search-input="true"
        data-explorer-query-input="search"
        className="min-w-0 flex-1 bg-transparent text-settings-detail text-foreground outline-none placeholder:text-muted-foreground"
        aria-label={t('auto.components.right.sidebar.SearchQueryRow.queryLabel', 'Search files')}
        placeholder={t(
          'auto.components.right.sidebar.SearchHeader.693cbeadd0',
          'Search file contents…'
        )}
        value={query}
        onChange={onQueryChange}
        onKeyDown={onKeyDown}
        spellCheck={false}
      />
      {loading ? <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" /> : null}
      {query ? (
        <Button
          type="button"
          variant="ghost-muted"
          size="icon-xs"
          className="size-6 [--icon-control-target:1.5rem]"
          aria-label={t('auto.components.right.sidebar.SearchQueryRow.clearLabel', 'Clear search')}
          onClick={onClearSearch}
        >
          <X className="size-3" />
        </Button>
      ) : null}
    </div>
  )
}
