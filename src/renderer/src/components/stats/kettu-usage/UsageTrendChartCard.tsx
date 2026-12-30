import React, { useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { UsageProviderId } from '../usage-overview-types'
import {
  formatCompactNumber,
  formatShortUsd,
  KETTU_PROVIDER_COLORS,
  KETTU_PROVIDER_LABELS
} from './kettu-usage-palette'
import type { KettuTrendBar, KettuTrendSeriesValue, KettuUsageMetric } from './kettu-usage-types'

function barMetricValue(bar: KettuTrendBar, metric: KettuUsageMetric): number {
  return metric === 'cost' ? bar.cost : metric === 'requests' ? bar.requests : bar.tokens
}

function seriesMetricValue(
  val: KettuTrendSeriesValue | undefined,
  metric: KettuUsageMetric
): number {
  if (!val) {
    return 0
  }
  return metric === 'cost' ? val.cost : metric === 'requests' ? val.requests : val.tokens
}

export function UsageTrendChartCard({
  unit,
  bars,
  seriesIds,
  seriesTotals,
  metric
}: {
  unit: 'hour' | 'day'
  bars: readonly KettuTrendBar[]
  seriesIds: readonly UsageProviderId[]
  seriesTotals: Readonly<Record<string, KettuTrendSeriesValue>>
  metric: KettuUsageMetric
}): React.JSX.Element {
  const t = useTranslate()
  const [hiddenSeries, setHiddenSeries] = useState<string[]>([])
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const activeSeries = useMemo(() => {
    const visible = seriesIds.filter((id) => !hiddenSeries.includes(id))
    return visible.length > 0 ? visible : [...seriesIds]
  }, [hiddenSeries, seriesIds])

  const formatVal = (val: number) =>
    metric === 'cost' ? formatShortUsd(val) : formatCompactNumber(val)

  const barTotals = useMemo(
    () =>
      bars.map((bar) => {
        if (seriesIds.length === 0) {
          return barMetricValue(bar, metric)
        }
        return activeSeries.reduce(
          (sum, id) => sum + seriesMetricValue(bar.bySeries[id], metric),
          0
        )
      }),
    [activeSeries, bars, metric, seriesIds.length]
  )

  const elapsedValues = bars
    .map((b, i) => (b.isFuture ? null : barTotals[i]!))
    .filter((v): v is number => v !== null)
  const totalSum = elapsedValues.reduce((sum, v) => sum + v, 0)
  const average = elapsedValues.length > 0 ? totalSum / elapsedValues.length : 0
  const activeCount = elapsedValues.filter((v) => v > 0).length
  const maxVal = Math.max(0, ...barTotals, average)
  const ceiling = maxVal > 0 ? maxVal * 1.15 : 1
  const peakIdx =
    maxVal > 0
      ? barTotals.reduce((best, val, idx) => (val > (barTotals[best] ?? 0) ? idx : best), 0)
      : -1
  const isEmpty = totalSum <= 0

  const title =
    metric === 'cost'
      ? unit === 'hour'
        ? t('kettuUsage.trend.costHourly', 'Hourly cost')
        : t('kettuUsage.trend.costDaily', 'Daily cost')
      : metric === 'requests'
        ? unit === 'hour'
          ? t('kettuUsage.trend.reqHourly', 'Hourly requests')
          : t('kettuUsage.trend.reqDaily', 'Daily requests')
        : unit === 'hour'
          ? t('kettuUsage.trend.tokensHourly', 'Hourly usage')
          : t('kettuUsage.trend.tokensDaily', 'Daily usage')

  const toggleSeries = (id: string) => {
    setHiddenSeries((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id)
      }
      if (activeSeries.length <= 1) {
        return prev
      }
      return [...prev, id]
    })
  }

  const labelStep = Math.max(1, Math.ceil(bars.length / 7))
  const hoveredBar = hoverIdx !== null ? bars[hoverIdx] : null
  const hoveredVal = hoverIdx !== null ? (barTotals[hoverIdx] ?? 0) : 0

  return (
    <section className="tavro-u-card tavro-u-span-8 flex min-h-[316px] flex-col" aria-label={title}>
      <header className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <h3 className="text-[13px] font-semibold text-foreground">{title}</h3>
        <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
          {seriesIds.map((id) => {
            const pressed = activeSeries.includes(id)
            return (
              <button
                key={id}
                type="button"
                aria-pressed={pressed}
                onClick={() => toggleSeries(id)}
                className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 transition-opacity hover:bg-muted/70 ${
                  pressed ? 'opacity-100' : 'opacity-40'
                }`}
              >
                <i
                  className="size-2 rounded-[2px]"
                  style={{ background: KETTU_PROVIDER_COLORS[id] }}
                />
                <span>{KETTU_PROVIDER_LABELS[id]}</span>
                <b className="font-medium text-foreground tabular-nums">
                  {formatVal(seriesMetricValue(seriesTotals[id], metric))}
                </b>
              </button>
            )
          })}
          {!isEmpty ? (
            <span className="inline-flex items-center gap-1.5 pl-1 text-muted-foreground">
              <i className="w-3 border-t-[1.5px] border-dashed border-foreground/55" />
              <span>
                {unit === 'hour'
                  ? t('kettuUsage.trend.avgHour', 'Avg / hr')
                  : t('kettuUsage.trend.avgDay', 'Daily avg')}
              </span>
            </span>
          ) : null}
        </div>
      </header>

      {isEmpty ? (
        <div className="flex flex-1 items-center justify-center px-4 text-xs text-muted-foreground">
          {t('kettuUsage.figures.none', 'No usage')}
        </div>
      ) : (
        <div className="relative flex flex-1 flex-col px-3.5 pt-2">
          <div className="relative flex flex-1 gap-2">
            <div className="flex w-10 shrink-0 flex-col justify-between pb-5 text-right text-[11px] text-muted-foreground tabular-nums">
              <span>{formatVal(ceiling)}</span>
              <span>{formatVal(ceiling / 2)}</span>
              <span>0</span>
            </div>
            <div
              className="relative flex flex-1 items-end pb-5"
              onPointerLeave={() => setHoverIdx(null)}
            >
              {[0, 50, 100].map((pct) => (
                <div
                  key={pct}
                  className="pointer-events-none absolute inset-x-0 border-t"
                  style={{
                    bottom: `calc(20px + (100% - 20px) * ${pct / 100})`,
                    borderColor:
                      pct === 0 ? 'var(--kettu-border-default)' : 'var(--kettu-border-subtle)'
                  }}
                />
              ))}
              {average > 0 ? (
                <div
                  className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-foreground/45"
                  style={{ bottom: `calc(20px + (100% - 20px) * ${average / ceiling})` }}
                />
              ) : null}
              <div className="relative flex h-[196px] w-full items-end">
                {bars.map((bar, idx) => {
                  const total = barTotals[idx] ?? 0
                  const heightPct = total > 0 ? Math.max(2, (total / ceiling) * 100) : 0
                  const showAxis = idx === 0 || idx === bars.length - 1 || idx % labelStep === 0
                  const isPeak = idx === peakIdx && total > 0
                  return (
                    <div
                      key={bar.key}
                      className="relative flex h-full flex-1 flex-col items-center justify-end"
                      style={{
                        background:
                          hoverIdx === idx
                            ? 'color-mix(in srgb, var(--foreground) 6%, transparent)'
                            : bar.isWeekend
                              ? 'var(--kettu-weekend)'
                              : undefined
                      }}
                      onPointerEnter={() => setHoverIdx(idx)}
                    >
                      {isPeak ? (
                        <span
                          className="pointer-events-none absolute mb-1 text-[10.5px] font-semibold whitespace-nowrap text-foreground tabular-nums"
                          style={{ bottom: `${heightPct}%` }}
                        >
                          {formatVal(total)}
                        </span>
                      ) : null}
                      <div
                        className="flex w-[68%] max-w-[22px] flex-col-reverse gap-[1px] overflow-hidden rounded-t-[3px]"
                        style={{ height: `${heightPct}%` }}
                      >
                        {seriesIds.length > 0 ? (
                          activeSeries.map((sid) => {
                            const sv = seriesMetricValue(bar.bySeries[sid], metric)
                            if (sv <= 0) {
                              return null
                            }
                            return (
                              <i
                                key={sid}
                                className="min-h-[1.5px] w-full"
                                style={{
                                  flexGrow: sv,
                                  background: KETTU_PROVIDER_COLORS[sid]
                                }}
                              />
                            )
                          })
                        ) : total > 0 ? (
                          <i
                            className="h-full w-full"
                            style={{ background: 'var(--kettu-series-1)' }}
                          />
                        ) : null}
                      </div>
                      {showAxis ? (
                        <span
                          className={`pointer-events-none absolute top-[calc(100%+4px)] text-[10.5px] whitespace-nowrap tabular-nums ${
                            bar.isToday ? 'font-medium text-foreground' : 'text-muted-foreground'
                          }`}
                        >
                          {bar.shortLabel}
                        </span>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <footer className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 pb-3 text-xs text-muted-foreground tabular-nums">
            {hoveredBar ? (
              <span className="text-foreground">
                <b className="font-medium">{hoveredBar.label}</b> · {formatVal(hoveredVal)}
              </span>
            ) : peakIdx >= 0 ? (
              <span>
                {t('kettuUsage.trend.busiest', 'Peak')}{' '}
                <b className="font-medium text-foreground">{bars[peakIdx]?.label}</b> ·{' '}
                {formatVal(barTotals[peakIdx] ?? 0)}
              </span>
            ) : null}
            <span>
              {t('kettuUsage.trend.activeCount', '{{active}} of {{total}} active', {
                active: activeCount,
                total: elapsedValues.length
              })}
            </span>
            <span>
              {unit === 'hour'
                ? t('kettuUsage.trend.avgHour', 'Avg / hr')
                : t('kettuUsage.trend.avgDay', 'Daily avg')}{' '}
              <b className="font-medium text-foreground">{formatVal(average)}</b>
            </span>
            {unit === 'day' ? (
              <span className="ml-auto inline-flex items-center gap-1.5">
                <i
                  className="size-2.5 rounded-[2px] border border-border"
                  style={{ background: 'var(--kettu-weekend)' }}
                />
                {t('kettuUsage.trend.weekends', 'Weekends')}
              </span>
            ) : null}
          </footer>
        </div>
      )}
    </section>
  )
}
