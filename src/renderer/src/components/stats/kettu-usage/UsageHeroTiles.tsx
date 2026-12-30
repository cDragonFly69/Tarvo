import React, { useState } from 'react'
import { ArrowRight, ChartLine } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { UsageLimitProviderGroup } from '../t3-code/usage-limits'
import { formatCompactNumber, formatShortUsd, splitCompactNumber } from './kettu-usage-palette'
import type { KettuHeroTileSummary, KettuUsageTab } from './kettu-usage-types'
import { UsageQuotaHeroTile } from './UsageQuotaHeroTile'

export function UsageHeroTiles({
  tab,
  heroTile,
  quotaGroups,
  now,
  onSelectTab
}: {
  tab: KettuUsageTab
  heroTile: KettuHeroTileSummary
  quotaGroups: readonly UsageLimitProviderGroup[]
  now: number
  onSelectTab: (next: KettuUsageTab) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [hoverDayIdx, setHoverDayIdx] = useState<number | null>(null)
  const hoveredDay = hoverDayIdx !== null ? heroTile.days[hoverDayIdx] : undefined
  const activeTokens = hoveredDay ? hoveredDay.tokens : heroTile.todayTokens
  const { num, unit } = splitCompactNumber(formatCompactNumber(activeTokens))
  const maxSpark = Math.max(1, ...heroTile.days.map((d) => d.tokens))

  return (
    <div
      className="tavro-u-tiles tavro-u-pad pt-4"
      role="tablist"
      aria-label={t('kettuUsage.tabs.label', 'Usage stats and plan limits')}
    >
      <button
        type="button"
        role="tab"
        data-kettu-usage-tab="usage"
        aria-selected={tab === 'usage'}
        onClick={() => onSelectTab('usage')}
        className="tavro-u-tile cursor-pointer"
      >
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
            <ChartLine className="size-3.5 shrink-0" aria-hidden="true" />
            <span className={tab === 'usage' ? 'text-foreground' : undefined}>
              {t('kettuUsage.tabs.usage', 'Usage stats')}
            </span>
            {tab !== 'usage' ? (
              <ArrowRight className="size-3.5 opacity-60" aria-hidden="true" />
            ) : null}
          </span>
          <span className="mt-auto flex items-baseline gap-1.5 overflow-hidden whitespace-nowrap tabular-nums">
            <span className="text-[28px] leading-8 font-semibold tracking-tight text-foreground">
              {num}
              {unit ? <small className="ml-0.5 text-[17px] font-semibold">{unit}</small> : null}
            </span>
            <em className="truncate text-[13px] not-italic text-muted-foreground">
              {hoveredDay && hoveredDay.dayKey !== heroTile.todayKey
                ? hoveredDay.dayKey
                : t('kettuUsage.tabs.todayTokens', "today's tokens")}
            </em>
          </span>
          <span className="mt-1.5 truncate text-xs text-muted-foreground tabular-nums">
            {hoveredDay ? (
              hoveredDay.tokens === 0 ? (
                t('kettuUsage.figures.none', 'No usage')
              ) : (
                <>
                  <b className="font-medium text-foreground">{hoveredDay.requests}</b>{' '}
                  {t('kettuUsage.tabs.requestsUnit', 'requests')}
                  {hoveredDay.cost !== null && hoveredDay.cost > 0 ? (
                    <>
                      {' · '}
                      {t('kettuUsage.tabs.aboutCost', 'est.')}{' '}
                      <b className="font-medium text-foreground">
                        {formatShortUsd(hoveredDay.cost)}
                      </b>
                    </>
                  ) : null}
                </>
              )
            ) : heroTile.last30Tokens === 0 ? (
              t('kettuUsage.tabs.noRecentUsage', 'No usage in the last 30 days')
            ) : (
              <>
                {t('kettuUsage.tabs.last30Label', 'Last 30d')}{' '}
                <b className="font-medium text-foreground">
                  {formatCompactNumber(heroTile.last30Tokens)}
                </b>
                {heroTile.last30Cost !== null && heroTile.last30Cost > 0 ? (
                  <>
                    {' · '}
                    {t('kettuUsage.tabs.aboutCost', 'est.')}{' '}
                    <b className="font-medium text-foreground">
                      {formatShortUsd(heroTile.last30Cost)}
                    </b>
                  </>
                ) : null}
              </>
            )}
          </span>
        </span>
        <span
          aria-hidden="true"
          className="relative grid h-11 w-[184px] items-end self-end pb-0.5"
          style={{
            gridTemplateColumns: `repeat(${heroTile.days.length}, minmax(0, 1fr))`,
            gap: '2px'
          }}
          onPointerLeave={() => setHoverDayIdx(null)}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            if (rect.width <= 0) {
              return
            }
            const idx = Math.floor(
              ((event.clientX - rect.left) / rect.width) * heroTile.days.length
            )
            setHoverDayIdx(Math.max(0, Math.min(heroTile.days.length - 1, idx)))
          }}
        >
          {heroTile.days.map((day, idx) => {
            const isLast = idx === heroTile.days.length - 1
            const isHovered = hoverDayIdx === idx
            const heightPct = day.tokens > 0 ? Math.max(8, (day.tokens / maxSpark) * 100) : 0
            return (
              <i
                key={day.dayKey}
                className="block w-full rounded-[1.5px] transition-colors"
                style={{
                  height: day.tokens > 0 ? `${heightPct.toFixed(1)}%` : '2px',
                  background: isHovered
                    ? 'var(--kettu-series-1)'
                    : isLast && hoverDayIdx === null
                      ? 'var(--kettu-series-1)'
                      : day.tokens > 0
                        ? 'color-mix(in srgb, var(--foreground) 18%, transparent)'
                        : 'color-mix(in srgb, var(--foreground) 8%, transparent)'
                }}
              />
            )
          })}
        </span>
      </button>

      <UsageQuotaHeroTile
        selected={tab === 'quota'}
        quotaGroups={quotaGroups}
        now={now}
        onSelect={() => onSelectTab('quota')}
      />
    </div>
  )
}
