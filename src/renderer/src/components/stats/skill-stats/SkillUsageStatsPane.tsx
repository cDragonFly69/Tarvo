import { Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { aggregateSkillStats } from '../../../../../shared/skill-stats/skill-stats-aggregator'
import {
  serializeSkillStatsCsv,
  serializeSkillStatsJson
} from '../../../../../shared/skill-stats/skill-stats-export'
import type { SkillStatsFilter } from '../../../../../shared/skill-stats/skill-stats-types'
import { SkillStatsDailyChart } from './SkillStatsDailyChart'
import { SkillStatsFilterBar } from './SkillStatsFilterBar'
import { SkillStatsLeaderboard } from './SkillStatsLeaderboard'
import { SkillStatsSummaryCards } from './SkillStatsSummaryCards'
import { SkillStatsUnusedSection } from './SkillStatsUnusedSection'
import { useSkillUsageStats } from './use-skill-usage-stats'

const DEFAULT_FILTER: SkillStatsFilter = {
  range: '30d',
  engine: 'all',
  trigger: 'all',
  query: ''
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function SkillUsageStatsPane() {
  const t = useTranslate()
  const [filter, setFilter] = useState<SkillStatsFilter>(DEFAULT_FILTER)
  const [initialNow] = useState(() => Date.now())
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const { snapshot, loading, refreshing, error, refresh } = useSkillUsageStats()

  const now = snapshot.scannedAt > 0 ? snapshot.scannedAt : initialNow
  const aggregated = useMemo(
    () => aggregateSkillStats(snapshot.inventory, snapshot.events, filter, now),
    [filter, now, snapshot.events, snapshot.inventory]
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isInputFocused =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable === true

      if (event.key === '/' && !isInputFocused && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        searchInputRef.current?.focus()
        return
      }

      if (event.key === 'Escape' && document.activeElement === searchInputRef.current) {
        event.preventDefault()
        event.stopPropagation()
        if (filter.query) {
          setFilter((prev) => ({ ...prev, query: '' }))
        } else {
          searchInputRef.current?.blur()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [filter.query])

  const handleExportCsv = () => {
    const csv = serializeSkillStatsCsv(aggregated)
    triggerDownload(csv, `skill-usage-stats-${filter.range}.csv`, 'text/csv;charset=utf-8')
    toast.success(t('skillStats.exportSuccess', 'Exported skill statistics'))
  }

  const handleExportJson = () => {
    const json = serializeSkillStatsJson(aggregated, filter)
    triggerDownload(
      json,
      `skill-usage-stats-${filter.range}.json`,
      'application/json;charset=utf-8'
    )
    toast.success(t('skillStats.exportSuccess', 'Exported skill statistics'))
  }

  return (
    <div
      data-slot="skill-usage-stats-pane"
      className="flex min-w-0 flex-col gap-5"
      aria-busy={loading || refreshing}
    >
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {t('skillStats.title', 'Skill usage & unused audit')}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            'skillStats.subtitle',
            'Track manual and automatic skill invocations across engines and audit unused local skills'
          )}
        </p>
      </header>

      <SkillStatsFilterBar
        filter={filter}
        searchInputRef={searchInputRef}
        refreshing={refreshing}
        onFilterChange={setFilter}
        onRefresh={refresh}
        onExportCsv={handleExportCsv}
        onExportJson={handleExportJson}
      />

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {t('skillStats.loadError', 'Could not load skill usage statistics: {{error}}', { error })}
        </p>
      ) : null}

      {loading ? (
        <div
          role="status"
          className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-card px-6 py-16 text-sm text-muted-foreground"
        >
          <LoadingSpinner className="size-5" />
          {t('skillStats.loading', 'Scanning installed skills and session logs…')}
        </div>
      ) : snapshot.inventory.length === 0 && snapshot.events.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-card px-6 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl border border-border/60 bg-muted/40">
            <Sparkles className="size-6 text-muted-foreground" aria-hidden />
          </span>
          <div className="flex max-w-md flex-col gap-1">
            <p className="text-sm font-medium text-foreground">
              {t('skillStats.emptyTitle', 'No local skills or invocations found')}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(
                'skillStats.emptyDescription',
                'Install skills under ~/.claude/skills, ~/.agents/skills, or ~/.gemini/skills to see usage statistics and unused audits.'
              )}
            </p>
          </div>
        </div>
      ) : (
        <>
          <SkillStatsSummaryCards summary={aggregated.summary} />
          <SkillStatsDailyChart series={aggregated.dailySeries} />
          <SkillStatsLeaderboard items={aggregated.leaderboard} />
          <SkillStatsUnusedSection
            unusedByGroup={aggregated.unusedByGroup}
            totalUnused={aggregated.summary.unusedSkillCount}
          />
        </>
      )}
    </div>
  )
}
