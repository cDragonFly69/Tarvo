import React from 'react'
import { ToggleButton } from './SearchResultItems'
import { CaseSensitive, WholeWord, Regex, Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Input } from '@/components/ui/input'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'

export type SearchFiltersProps = {
  caseSensitive: boolean
  wholeWord: boolean
  useRegex: boolean
  onToggleCaseSensitive: () => void
  onToggleWholeWord: () => void
  onToggleRegex: () => void
  includePattern: string
  excludePattern: string
  onIncludeChange: (value: string) => void
  onExcludeChange: (value: string) => void
  includeInputRef?: React.RefObject<HTMLInputElement | null>
  excludeInputRef?: React.RefObject<HTMLInputElement | null>
}

export function SearchFilters({
  caseSensitive,
  wholeWord,
  useRegex,
  onToggleCaseSensitive,
  onToggleWholeWord,
  onToggleRegex,
  includePattern,
  excludePattern,
  onIncludeChange,
  onExcludeChange,
  includeInputRef,
  excludeInputRef
}: SearchFiltersProps): React.JSX.Element {
  const t = useTranslate()
  const activeCount =
    Number(Boolean(includePattern.trim())) + Number(Boolean(excludePattern.trim()))

  return (
    <Collapsible
      defaultOpen={activeCount > 0}
      className="mx-2 mb-1"
      data-ignore-file-explorer-keys="true"
    >
      <div className="flex items-center gap-1">
        <ToggleButton
          active={caseSensitive}
          onClick={onToggleCaseSensitive}
          title={t('auto.components.right.sidebar.SearchHeader.464ae3974f', 'Match Case')}
        >
          <CaseSensitive className="size-3.5" />
        </ToggleButton>
        <ToggleButton
          active={wholeWord}
          onClick={onToggleWholeWord}
          title={t('auto.components.right.sidebar.SearchHeader.4567e6e0b6', 'Match Whole Word')}
        >
          <WholeWord className="size-3.5" />
        </ToggleButton>
        <ToggleButton
          active={useRegex}
          onClick={onToggleRegex}
          title={t(
            'auto.components.right.sidebar.SearchHeader.6234a5ef85',
            'Use Regular Expression'
          )}
        >
          <Regex className="size-3.5" />
        </ToggleButton>
        <span className="flex-1" />
        {activeCount > 0 && (
          <span className="text-2xs tabular-nums text-muted-foreground">
            {t('fileSearch.filters.active', '{{count}} active', { count: activeCount })}
          </span>
        )}
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {t('fileSearch.filters.active', '{{count}} active', { count: activeCount })}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('fileSearch.filters.toggle', 'Toggle search details')}
              >
                <Ellipsis />
              </Button>
            </CollapsibleTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {t('fileSearch.filters.toggle', 'Toggle search details')}
          </TooltipContent>
        </Tooltip>
      </div>
      <CollapsibleContent animation="height">
        <div className="space-y-2 pb-2 pt-1">
          <label className="flex flex-col gap-1">
            <span className="text-2xs text-muted-foreground">
              {t('auto.components.right.sidebar.SearchFilters.a69ee1bd0e', 'files to include')}
            </span>
            <Input
              ref={includeInputRef}
              type="text"
              data-file-search-input="true"
              density="compact"
              placeholder={t(
                'auto.components.right.sidebar.SearchFilters.8a77efcbd1',
                'e.g. *.ts, src/**'
              )}
              value={includePattern}
              onChange={(e) => onIncludeChange(e.target.value)}
              spellCheck={false}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-2xs text-muted-foreground">
              {t('auto.components.right.sidebar.SearchFilters.0a6412a895', 'files to exclude')}
            </span>
            <Input
              ref={excludeInputRef}
              type="text"
              data-file-search-input="true"
              density="compact"
              placeholder={t(
                'auto.components.right.sidebar.SearchFilters.01e4671ccf',
                'e.g. *.min.js, dist/**'
              )}
              value={excludePattern}
              onChange={(e) => onExcludeChange(e.target.value)}
              spellCheck={false}
            />
          </label>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
