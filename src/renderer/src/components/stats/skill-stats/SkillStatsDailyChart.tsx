import { useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { SKILL_INVOCATION_ENGINES } from '../../../../../shared/skill-stats/skill-stats-aggregator'
import type {
  SkillDailySeriesPoint,
  SkillInvocationEngine
} from '../../../../../shared/skill-stats/skill-stats-types'
import { formatCount } from '../t3-code/usage-format'

const ENGINE_META: Readonly<
  Record<SkillInvocationEngine, { label: string; colorClass: string; swatchColor: string }>
> = {
  claude: {
    label: 'Claude',
    colorClass: 'bg-amber-500/85 dark:bg-amber-400/85',
    swatchColor: 'rgb(245 158 11)'
  },
  codex: {
    label: 'Codex',
    colorClass: 'bg-emerald-500/85 dark:bg-emerald-400/85',
    swatchColor: 'rgb(16 185 129)'
  },
  antigravity: {
    label: 'Antigravity',
    colorClass: 'bg-sky-500/85 dark:bg-sky-400/85',
    swatchColor: 'rgb(14 165 233)'
  },
  deepseek: {
    label: 'DeepSeek',
    colorClass: 'bg-indigo-500/85 dark:bg-indigo-400/85',
    swatchColor: 'rgb(99 102 241)'
  },
  opencode: {
    label: 'OpenCode',
    colorClass: 'bg-rose-500/85 dark:bg-rose-400/85',
    swatchColor: 'rgb(244 63 94)'
  },
  other: {
    label: 'Other',
    colorClass: 'bg-slate-400/85 dark:bg-slate-500/85',
    swatchColor: 'rgb(148 163 184)'
  }
}

export function SkillStatsDailyChart({ series }: { series: readonly SkillDailySeriesPoint[] }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [hoveredDay, setHoveredDay] = useState<string | null>(null)

  const maxTotal = series.reduce((max, point) => Math.max(max, point.total), 0)
  const hoveredPoint = hoveredDay
    ? (series.find((point) => point.day === hoveredDay) ?? null)
    : null

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-5"
      aria-label={t('skillStats.chartTitle', 'Daily invocations by engine')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t('skillStats.chartTitle', 'Daily invocations by engine')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {hoveredPoint
              ? `${hoveredPoint.day} · ${t('skillStats.chartTotalCalls', '{{total}} calls', {
                  total: formatCount(hoveredPoint.total, locale)
                })}`
              : t('skillStats.chartHint', 'Hover a bar to inspect engine breakdown')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {SKILL_INVOCATION_ENGINES.map((engine) => {
            const meta = ENGINE_META[engine]
            const count = hoveredPoint ? hoveredPoint.byEngine[engine] : null
            return (
              <span
                key={engine}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: meta.swatchColor }}
                  aria-hidden
                />
                <span>
                  {engine === 'other' ? t('skillStats.engineOther', 'Other') : meta.label}
                  {count !== null && count > 0 ? ` (${formatCount(count, locale)})` : ''}
                </span>
              </span>
            )
          })}
        </div>
      </div>

      {series.length === 0 || maxTotal === 0 ? (
        <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-border/60 text-xs text-muted-foreground">
          {t('skillStats.chartEmpty', 'No invocations in the selected window.')}
        </div>
      ) : (
        <div className="flex h-40 items-end gap-1 pt-4">
          {series.map((point) => {
            const barHeightPct = maxTotal > 0 ? Math.max((point.total / maxTotal) * 100, 0) : 0
            const activeEngines = SKILL_INVOCATION_ENGINES.filter(
              (engine) => point.byEngine[engine] > 0
            )
            const tooltipText = [
              point.day,
              ...activeEngines.map(
                (engine) =>
                  `${engine === 'other' ? t('skillStats.engineOther', 'Other') : ENGINE_META[engine].label}: ${point.byEngine[engine]}`
              )
            ].join(' · ')

            return (
              <button
                key={point.day}
                type="button"
                onMouseEnter={() => setHoveredDay(point.day)}
                onMouseLeave={() => setHoveredDay(null)}
                onFocus={() => setHoveredDay(point.day)}
                onBlur={() => setHoveredDay(null)}
                title={tooltipText}
                aria-label={tooltipText}
                className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 focus:outline-none"
              >
                <div className="flex w-full flex-1 items-end justify-center">
                  <div
                    className="flex w-full max-w-5 flex-col-reverse overflow-hidden rounded-t-sm transition-all duration-200 group-hover:opacity-90"
                    style={{
                      height: point.total > 0 ? `${Math.max(barHeightPct, 4)}%` : '2px',
                      backgroundColor: point.total === 0 ? 'var(--border)' : undefined
                    }}
                  >
                    {activeEngines.map((engine) => {
                      const sharePct = (point.byEngine[engine] / point.total) * 100
                      return (
                        <div
                          key={engine}
                          className={ENGINE_META[engine].colorClass}
                          style={{ height: `${sharePct}%` }}
                        />
                      )
                    })}
                  </div>
                </div>
                <span className="hidden truncate text-[10px] text-muted-foreground tabular-nums sm:block">
                  {series.length <= 14 ? point.day.slice(5) : ''}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
