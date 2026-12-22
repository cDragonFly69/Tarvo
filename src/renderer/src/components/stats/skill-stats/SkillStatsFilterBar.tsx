import { Download, RefreshCw, Search, X } from 'lucide-react'
import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { SKILL_INVOCATION_ENGINES } from '../../../../../shared/skill-stats/skill-stats-aggregator'
import type {
  SkillInvocationEngine,
  SkillInvocationTrigger,
  SkillStatsFilter,
  SkillStatsRange
} from '../../../../../shared/skill-stats/skill-stats-types'
import { Toggle, ToggleGroup } from '../t3-code/UsageToggleGroup'

const PILL_CLASS =
  'h-7 rounded-full px-3 text-xs font-medium data-[state=on]:bg-foreground data-[state=on]:text-background data-[state=on]:shadow-none dark:data-[state=on]:bg-foreground dark:data-[state=on]:text-background sm:text-xs'

const ENGINE_LABELS: Readonly<Record<SkillInvocationEngine, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  deepseek: 'DeepSeek',
  opencode: 'OpenCode',
  other: 'Other'
}

function isSkillStatsRange(value: string | undefined): value is SkillStatsRange {
  return value === '7d' || value === '30d' || value === 'all'
}

function isTriggerFilter(value: string | undefined): value is 'all' | SkillInvocationTrigger {
  return value === 'all' || value === 'manual' || value === 'auto'
}

export function SkillStatsFilterBar({
  filter,
  searchInputRef,
  refreshing,
  onFilterChange,
  onRefresh,
  onExportCsv,
  onExportJson
}: {
  filter: SkillStatsFilter
  searchInputRef: RefObject<HTMLInputElement | null>
  refreshing: boolean
  onFilterChange: (next: SkillStatsFilter) => void
  onRefresh: () => void
  onExportCsv: () => void
  onExportJson: () => void
}) {
  const t = useTranslate()

  const rangeOptions: readonly { value: SkillStatsRange; label: string }[] = [
    { value: '7d', label: t('skillStats.range7d', '7 days') },
    { value: '30d', label: t('skillStats.range30d', '30 days') },
    { value: 'all', label: t('skillStats.rangeAll', 'All time') }
  ]

  const triggerOptions: readonly { value: 'all' | SkillInvocationTrigger; label: string }[] = [
    { value: 'all', label: t('skillStats.triggerAll', 'All triggers') },
    { value: 'manual', label: t('skillStats.triggerManual', 'Manual') },
    { value: 'auto', label: t('skillStats.triggerAuto', 'Auto') }
  ]

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          aria-label={t('skillStats.rangeFilter', 'Time range')}
          className="rounded-full bg-muted/60 p-0.5"
          value={[filter.range]}
          onValueChange={(next) => {
            const value = next[0]
            if (isSkillStatsRange(value)) {
              onFilterChange({ ...filter, range: value })
            }
          }}
        >
          {rangeOptions.map((option) => (
            <Toggle key={option.value} className={PILL_CLASS} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>

        <ToggleGroup
          aria-label={t('skillStats.triggerFilter', 'Trigger mode')}
          className="rounded-full bg-muted/60 p-0.5"
          value={[filter.trigger]}
          onValueChange={(next) => {
            const value = next[0]
            if (isTriggerFilter(value)) {
              onFilterChange({ ...filter, trigger: value })
            }
          }}
        >
          {triggerOptions.map((option) => (
            <Toggle key={option.value} className={PILL_CLASS} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>

        <Select
          value={filter.engine}
          onValueChange={(value) =>
            onFilterChange({
              ...filter,
              engine: value === 'all' ? 'all' : (value as SkillInvocationEngine)
            })
          }
        >
          <SelectTrigger
            size="xs"
            className="h-8 w-auto min-w-[7.5rem] rounded-full border-border/70 bg-card px-3 text-xs"
            aria-label={t('skillStats.engineFilter', 'Engine')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" position="popper">
            <SelectItem value="all">{t('skillStats.engineAll', 'All engines')}</SelectItem>
            {SKILL_INVOCATION_ENGINES.map((engine) => (
              <SelectItem key={engine} value={engine}>
                {engine === 'other' ? t('skillStats.engineOther', 'Other') : ENGINE_LABELS[engine]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            ref={searchInputRef}
            type="search"
            density="compact"
            value={filter.query}
            onChange={(event) => onFilterChange({ ...filter, query: event.target.value })}
            placeholder={t('skillStats.searchPlaceholder', 'Search skills ( / )')}
            aria-label={t('skillStats.searchLabel', 'Search skills')}
            className="h-8 w-48 pl-8 pr-7 text-xs sm:w-56"
          />
          {filter.query ? (
            <button
              type="button"
              onClick={() => onFilterChange({ ...filter, query: '' })}
              aria-label={t('skillStats.clearSearch', 'Clear search')}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          ) : null}
        </div>

        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onExportCsv}
          className="h-8 gap-1.5 rounded-full px-3 text-xs"
        >
          <Download className="size-3.5" />
          {t('skillStats.exportCsv', 'Export CSV')}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onExportJson}
          className="h-8 gap-1.5 rounded-full px-3 text-xs"
        >
          <Download className="size-3.5" />
          {t('skillStats.exportJson', 'Export JSON')}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          aria-label={t('skillStats.refresh', 'Refresh skill statistics')}
        >
          <RefreshCw className={refreshing ? 'size-4 animate-spin' : 'size-4'} />
        </Button>
      </div>
    </div>
  )
}
