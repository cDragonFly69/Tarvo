import React, { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { formatCompactNumber, formatShortUsd } from './kettu-usage-palette'
import type { KettuTimeOfDayModel, KettuUsageMetric } from './kettu-usage-types'

function formatHour(hour: number): string {
  return `${String(hour % 24).padStart(2, '0')}:00`
}

export function UsageTimeOfDayCard({
  timeOfDay,
  metric,
  rangeLabel
}: {
  timeOfDay: KettuTimeOfDayModel
  metric: KettuUsageMetric
  rangeLabel: string
}): React.JSX.Element {
  const t = useTranslate()
  const [hoverHour, setHoverHour] = useState<number | null>(null)

  const valueOf = (slot: KettuTimeOfDayModel['hours'][number]) =>
    metric === 'cost' ? slot.cost : metric === 'requests' ? slot.requests : slot.tokens
  const formatVal = (v: number) => (metric === 'cost' ? formatShortUsd(v) : formatCompactNumber(v))

  const values = timeOfDay.hours.map(valueOf)
  const maxVal = Math.max(0, ...values)
  const peakHour = maxVal > 0 ? values.indexOf(maxVal) : null

  const bandSegments: [number, number][] = timeOfDay.busiestWindow
    ? timeOfDay.busiestWindow.startHour + 3 <= 24
      ? [[timeOfDay.busiestWindow.startHour, timeOfDay.busiestWindow.startHour + 3]]
      : [
          [timeOfDay.busiestWindow.startHour, 24],
          [0, timeOfDay.busiestWindow.startHour + 3 - 24]
        ]
    : []

  const hoveredVal = hoverHour !== null ? (values[hoverHour] ?? 0) : 0

  return (
    <section
      className="tavro-u-card tavro-u-span-4 flex flex-col"
      aria-label={t('kettuUsage.timeOfDay.title', 'Time of day')}
    >
      <header className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <h3 className="text-[13px] font-semibold text-foreground">
          {t('kettuUsage.timeOfDay.title', 'Time of day')}
        </h3>
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {hoverHour !== null
            ? `${formatHour(hoverHour)}–${formatHour(hoverHour + 1)} · ${formatVal(hoveredVal)}`
            : rangeLabel}
        </span>
      </header>

      {peakHour === null ? (
        <div className="flex flex-1 items-center justify-center px-4 py-8 text-xs text-muted-foreground">
          {t('kettuUsage.figures.none', 'No usage')}
        </div>
      ) : (
        <div className="flex flex-1 flex-col px-3.5 pb-3">
          <div className="flex min-h-[124px] flex-1 flex-col pt-2">
            <div
              className="relative grid flex-1 items-end border-b"
              style={{
                gridTemplateColumns: 'repeat(24, minmax(0, 1fr))',
                borderColor: 'var(--kettu-border-default)'
              }}
              onPointerLeave={() => setHoverHour(null)}
            >
              {bandSegments.map(([start, end]) => (
                <span
                  key={start}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0"
                  style={{
                    left: `${(start / 24) * 100}%`,
                    width: `${((end - start) / 24) * 100}%`,
                    background: 'var(--kettu-band)'
                  }}
                />
              ))}
              {timeOfDay.hours.map((slot, idx) => {
                const v = values[idx] ?? 0
                const pct = v > 0 ? Math.max(3, (v / maxVal) * 100) : 0
                const isPeak = idx === peakHour
                return (
                  <span
                    key={slot.hour}
                    className="relative flex h-full items-end justify-center"
                    onPointerEnter={() => setHoverHour(slot.hour)}
                  >
                    <i
                      className="block w-[calc(100%-3px)] rounded-t-[2px] transition-opacity"
                      style={{
                        height: `${pct}%`,
                        background: isPeak ? 'var(--kettu-heat-hue)' : 'var(--kettu-hour-bar)',
                        opacity: hoverHour !== null && hoverHour !== slot.hour ? 0.55 : 1
                      }}
                    />
                  </span>
                )
              })}
            </div>
            <div className="relative mt-1.5 h-4 text-[10.5px] text-muted-foreground tabular-nums">
              {[0, 6, 12, 18].map((h) => (
                <span key={h} className="absolute" style={{ left: `${(h / 24) * 100}%` }}>
                  {formatHour(h)}
                </span>
              ))}
            </div>
          </div>

          <footer className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>
              {t('kettuUsage.timeOfDay.busiest', 'Peak')}{' '}
              <b className="font-medium text-foreground">{formatHour(peakHour)}</b>
            </span>
            {timeOfDay.busiestWindow ? (
              <span className="inline-flex items-center gap-1">
                <i
                  className="size-2.5 rounded-[2px]"
                  style={{
                    background: 'var(--kettu-band)',
                    border: '1px solid var(--kettu-heat-hue)'
                  }}
                />
                {t('kettuUsage.timeOfDay.windowShare', '{{from}}–{{to}} holds {{share}}%', {
                  from: formatHour(timeOfDay.busiestWindow.startHour),
                  to: formatHour(timeOfDay.busiestWindow.startHour + 3),
                  share: Math.round(timeOfDay.busiestWindow.share * 100)
                })}
              </span>
            ) : null}
            {timeOfDay.quietestHour !== null ? (
              <span>
                {t('kettuUsage.timeOfDay.quietest', 'Quietest')}{' '}
                <b className="font-medium text-foreground">{formatHour(timeOfDay.quietestHour)}</b>
              </span>
            ) : null}
          </footer>
        </div>
      )}
    </section>
  )
}
