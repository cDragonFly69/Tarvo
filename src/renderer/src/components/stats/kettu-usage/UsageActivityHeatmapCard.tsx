import React, { useMemo, useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatCompactNumber } from './kettu-usage-palette'
import type { KettuHeatmapModel } from './kettu-usage-types'

export function UsageActivityHeatmapCard({
  heatmap
}: {
  heatmap: KettuHeatmapModel
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const monthLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { month: 'short' })
    const result: { col: number; text: string }[] = []
    for (let col = 0; col < heatmap.weeks; col++) {
      const cell = heatmap.cells[col * 7]
      if (!cell) {
        continue
      }
      const date = new Date(cell.dateMs)
      if (date.getDate() > 7) {
        continue
      }
      const prev = result.at(-1)
      if (prev && col - prev.col < 3) {
        continue
      }
      result.push({ col, text: fmt.format(date) })
    }
    return result
  }, [heatmap.cells, heatmap.weeks, locale])

  const weekdayName = (dow: number, style: 'short' | 'long') => {
    // 2024-01-07 is a Sunday (dow 0)
    const ref = new Date(2024, 0, 7 + dow)
    return new Intl.DateTimeFormat(locale, { weekday: style }).format(ref)
  }

  const hoveredCell = hoverIdx !== null ? heatmap.cells[hoverIdx] : null
  const noneLabel = t('kettuUsage.activity.none', 'None')

  return (
    <section
      className="tavro-u-card tavro-u-span-8 flex flex-col"
      aria-label={t('kettuUsage.activity.title', 'Activity')}
    >
      <header className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
        <h3 className="text-[13px] font-semibold text-foreground">
          {t('kettuUsage.activity.title', 'Activity')}
        </h3>
        <span className="truncate text-xs text-muted-foreground">
          {hoveredCell
            ? `${hoveredCell.dayKey} · ${
                hoveredCell.tokens > 0
                  ? `${formatCompactNumber(hoveredCell.tokens)} tokens`
                  : t('kettuUsage.figures.none', 'No usage')
              }`
            : heatmap.hasOutOfRangeData
              ? t('kettuUsage.activity.spanGray', 'Last 12 months · outside range shown in gray')
              : t('kettuUsage.activity.span', 'Last 12 months')}
        </span>
        <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
          <span>{t('kettuUsage.activity.less', 'Less')}</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <i key={lvl} className="tavro-u-heat-cell size-2.5" data-level={lvl} />
          ))}
          <span>{t('kettuUsage.activity.more', 'More')}</span>
        </span>
      </header>

      <div className="flex flex-1 items-center px-3.5 pb-2">
        <div
          className="grid w-full"
          style={{ gridTemplateColumns: '26px minmax(0, 1fr)', gridTemplateRows: '16px auto' }}
        >
          <div
            className="col-start-2 grid text-[10.5px] leading-3 text-muted-foreground"
            style={{
              gridTemplateColumns: `repeat(${heatmap.weeks}, minmax(0, 1fr))`,
              columnGap: '3px'
            }}
          >
            {monthLabels.map((m) => (
              <span
                key={m.col}
                style={{ gridColumnStart: m.col + 1 }}
                className="whitespace-nowrap"
              >
                {m.text}
              </span>
            ))}
          </div>
          <div className="row-start-2 grid grid-rows-7 items-center text-[10px] leading-none text-muted-foreground">
            <span>{weekdayName(1, 'short')}</span>
            <span />
            <span>{weekdayName(3, 'short')}</span>
            <span />
            <span>{weekdayName(5, 'short')}</span>
            <span />
            <span />
          </div>
          <div
            className="tavro-u-heat-grid col-start-2 row-start-2"
            style={{ gridTemplateColumns: `repeat(${heatmap.weeks}, minmax(0, 1fr))` }}
            onPointerLeave={() => setHoverIdx(null)}
          >
            {heatmap.cells.map((cell, idx) => (
              <i
                key={cell.dayKey}
                className="tavro-u-heat-cell"
                data-level={cell.level}
                data-out={cell.level > 0 && !cell.inRange ? 'true' : undefined}
                data-today={cell.isToday ? 'true' : undefined}
                data-future={cell.isFuture ? 'true' : undefined}
                title={`${cell.dayKey}: ${cell.tokens > 0 ? formatCompactNumber(cell.tokens) : '0'}`}
                onPointerEnter={() => setHoverIdx(idx)}
              />
            ))}
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-y-2 border-t border-border/40 px-3.5 py-2.5 text-xs sm:grid-cols-5">
        <div className="min-w-0 pr-2">
          <dt className="truncate text-muted-foreground">
            {t('kettuUsage.activity.activeDays', 'Active days')}
          </dt>
          <dd className="mt-0.5 truncate font-semibold text-foreground tabular-nums">
            {heatmap.activeDays}
            <small className="ml-1 font-normal text-muted-foreground">/{heatmap.totalDays}</small>
          </dd>
        </div>
        <div className="min-w-0 border-l border-border/40 pl-3 pr-2">
          <dt className="truncate text-muted-foreground">
            {t('kettuUsage.activity.dailyAvg', 'Daily avg')}
          </dt>
          <dd className="mt-0.5 truncate font-semibold text-foreground tabular-nums">
            {heatmap.dailyAverage !== null ? formatCompactNumber(heatmap.dailyAverage) : noneLabel}
          </dd>
        </div>
        <div className="min-w-0 border-l border-border/40 pl-3 pr-2">
          <dt className="truncate text-muted-foreground">
            {t('kettuUsage.activity.currentStreak', 'Current streak')}
          </dt>
          <dd className="mt-0.5 truncate font-semibold text-foreground tabular-nums">
            {heatmap.currentStreak > 0
              ? t('kettuUsage.activity.daysUnit', '{{count}}d', { count: heatmap.currentStreak })
              : noneLabel}
          </dd>
        </div>
        <div className="min-w-0 border-l border-border/40 pl-3 pr-2">
          <dt className="truncate text-muted-foreground">
            {t('kettuUsage.activity.longestStreak', 'Longest streak')}
          </dt>
          <dd className="mt-0.5 truncate font-semibold text-foreground tabular-nums">
            {heatmap.longestStreak > 0
              ? t('kettuUsage.activity.daysUnit', '{{count}}d', { count: heatmap.longestStreak })
              : noneLabel}
          </dd>
        </div>
        <div className="min-w-0 border-l border-border/40 pl-3">
          <dt className="truncate text-muted-foreground">
            {t('kettuUsage.activity.busiestWeekday', 'Busiest day')}
          </dt>
          <dd className="mt-0.5 truncate font-semibold text-foreground tabular-nums">
            {heatmap.busiestWeekday ? (
              <>
                {weekdayName(heatmap.busiestWeekday.weekday, 'long')}
                <small className="ml-1 font-normal text-muted-foreground">
                  {Math.round(heatmap.busiestWeekday.share * 100)}%
                </small>
              </>
            ) : (
              noneLabel
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}
