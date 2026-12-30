import React, { useState } from 'react'
import { Activity, ArrowUpRight, Coins, Database } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import {
  formatCompactNumber,
  formatDeltaPercent,
  formatShortUsd,
  KETTU_TOKEN_PART_COLORS
} from './kettu-usage-palette'
import type { KettuKpiSummary, KettuTokenParts, KettuUsageMetric } from './kettu-usage-types'

function SparkBars({
  values,
  labels,
  format,
  onHover
}: {
  values: readonly number[]
  labels: readonly string[]
  format: (v: number) => string
  onHover: (item: { label: string; value: string } | null) => void
}): React.JSX.Element {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const maxVal = Math.max(1, ...values)

  return (
    <span
      aria-hidden="true"
      className="mt-2 grid h-9 w-full items-end"
      style={{
        gridTemplateColumns: `repeat(${Math.max(1, values.length)}, minmax(0, 1fr))`,
        gap: values.length > 45 ? '1px' : '2px'
      }}
      onPointerLeave={() => {
        setHoverIdx(null)
        onHover(null)
      }}
      onPointerMove={(event) => {
        if (values.length === 0) {
          return
        }
        const rect = event.currentTarget.getBoundingClientRect()
        if (rect.width <= 0) {
          return
        }
        const rawIdx = Math.floor(((event.clientX - rect.left) / rect.width) * values.length)
        const idx = Math.max(0, Math.min(values.length - 1, rawIdx))
        setHoverIdx(idx)
        onHover({ label: labels[idx] ?? '', value: format(values[idx] ?? 0) })
      }}
    >
      {values.map((v, idx) => {
        const isLast = idx === values.length - 1
        const isOn = hoverIdx === idx
        const pct = v > 0 ? Math.max(8, (v / maxVal) * 100) : 0
        return (
          <i
            key={labels[idx] ?? idx}
            className="block w-full rounded-[1.5px] transition-colors"
            style={{
              height: v > 0 ? `${pct.toFixed(1)}%` : '2px',
              background: isOn
                ? 'var(--kettu-series-1)'
                : isLast && hoverIdx === null
                  ? 'var(--kettu-series-1)'
                  : v > 0
                    ? 'color-mix(in srgb, var(--foreground) 17%, transparent)'
                    : 'color-mix(in srgb, var(--foreground) 8%, transparent)'
            }}
          />
        )
      })}
    </span>
  )
}

function MetricCard({
  icon,
  label,
  value,
  delta,
  selected,
  values,
  labels,
  format,
  detail,
  onSelect
}: {
  icon: React.ReactNode
  label: string
  value: string | null
  delta: string | null
  selected: boolean
  values: readonly number[]
  labels: readonly string[]
  format: (v: number) => string
  detail: React.ReactNode
  onSelect: () => void
}): React.JSX.Element {
  const [reading, setReading] = useState<{ label: string; value: string } | null>(null)
  return (
    <button
      type="button"
      className="tavro-u-fig cursor-pointer"
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="flex h-[18px] items-center justify-between gap-2 text-xs">
        <span
          className={`flex shrink-0 items-center gap-1.5 ${selected ? 'text-foreground' : 'text-muted-foreground'}`}
        >
          {icon}
          <span>{label}</span>
        </span>
        <span className="truncate text-[11px] text-muted-foreground tabular-nums">
          {reading ? (
            <>
              {reading.label} <b className="font-medium text-foreground">{reading.value}</b>
            </>
          ) : delta ? (
            <b className="font-medium text-foreground/80">{delta}</b>
          ) : null}
        </span>
      </span>
      <strong
        className={`mt-1.5 truncate text-[25px] leading-8 font-semibold tabular-nums ${
          value ? 'text-foreground' : 'text-muted-foreground/45'
        }`}
      >
        {value ?? '—'}
      </strong>
      <SparkBars values={values} labels={labels} format={format} onHover={setReading} />
      <span className="mt-2 truncate text-xs text-muted-foreground tabular-nums">{detail}</span>
    </button>
  )
}

export function UsageKpiTotalsRow({
  kpis,
  metric,
  onSelectMetric
}: {
  kpis: KettuKpiSummary
  metric: KettuUsageMetric
  onSelectMetric: (next: KettuUsageMetric) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [hoverPart, setHoverPart] = useState<keyof KettuTokenParts | null>(null)
  const hasData = kpis.tokens > 0 || kpis.requests > 0
  const avgTokens = kpis.activePeriods > 0 ? kpis.tokens / kpis.activePeriods : null
  const avgRequests = kpis.activePeriods > 0 ? kpis.requests / kpis.activePeriods : null
  const unitLabel =
    kpis.periodUnit === 'hour'
      ? t('kettuUsage.figures.perHour', '/ hr')
      : t('kettuUsage.figures.perDay', '/ day')

  const partKeys: { key: keyof KettuTokenParts; label: string }[] = [
    { key: 'cacheRead', label: t('kettuUsage.parts.cacheReadShort', 'Read') },
    { key: 'cacheWrite', label: t('kettuUsage.parts.cacheWriteShort', 'Write') },
    { key: 'input', label: t('kettuUsage.parts.input', 'Input') },
    { key: 'output', label: t('kettuUsage.parts.output', 'Output') }
  ]
  const totalParts =
    kpis.parts.input + kpis.parts.output + kpis.parts.cacheRead + kpis.parts.cacheWrite
  const visibleParts = partKeys.filter((p) => kpis.parts[p.key] > 0)

  return (
    <section
      className="tavro-u-figs tavro-u-span-12"
      aria-label={t('kettuUsage.figures.label', 'Usage totals')}
    >
      <MetricCard
        icon={<Activity className="size-3.5" aria-hidden="true" />}
        label={t('kettuUsage.figures.tokens', 'Tokens')}
        value={hasData ? formatCompactNumber(kpis.tokens) : null}
        delta={formatDeltaPercent(kpis.tokensDelta)}
        selected={metric === 'tokens'}
        values={kpis.tokensSeries}
        labels={kpis.sparkLabels}
        format={formatCompactNumber}
        detail={
          avgTokens !== null
            ? t(
                'kettuUsage.figures.avgWithActive',
                '{{avg}} {{unit}} · {{active}}/{{total}} active',
                {
                  avg: formatCompactNumber(avgTokens),
                  unit: unitLabel,
                  active: kpis.activePeriods,
                  total: kpis.totalPeriods
                }
              )
            : t('kettuUsage.figures.none', 'No usage')
        }
        onSelect={() => onSelectMetric('tokens')}
      />

      <MetricCard
        icon={<ArrowUpRight className="size-3.5" aria-hidden="true" />}
        label={t('kettuUsage.figures.requests', 'Requests')}
        value={hasData ? formatCompactNumber(kpis.requests) : null}
        delta={formatDeltaPercent(kpis.requestsDelta)}
        selected={metric === 'requests'}
        values={kpis.requestsSeries}
        labels={kpis.sparkLabels}
        format={formatCompactNumber}
        detail={
          avgRequests !== null && kpis.requests > 0
            ? t('kettuUsage.figures.reqAvgDetail', '{{avg}} {{unit}} · {{perReq}} / req', {
                avg: formatCompactNumber(
                  avgRequests < 10 ? Math.round(avgRequests * 10) / 10 : Math.round(avgRequests)
                ),
                unit: unitLabel,
                perReq: formatCompactNumber(kpis.tokens / kpis.requests)
              })
            : t('kettuUsage.figures.none', 'No usage')
        }
        onSelect={() => onSelectMetric('requests')}
      />

      <MetricCard
        icon={<Coins className="size-3.5" aria-hidden="true" />}
        label={t('kettuUsage.figures.cost', 'Est. cost')}
        value={kpis.cost !== null ? formatShortUsd(kpis.cost) : null}
        delta={formatDeltaPercent(kpis.costDelta)}
        selected={metric === 'cost'}
        values={kpis.costSeries}
        labels={kpis.sparkLabels}
        format={(v) => formatShortUsd(v)}
        detail={
          kpis.cost !== null && kpis.requests > 0
            ? t('kettuUsage.figures.costPerReq', '{{cost}} / req', {
                cost: formatShortUsd(kpis.cost / kpis.requests)
              })
            : hasData
              ? t('kettuUsage.figures.noPrice', 'No pricing reported')
              : t('kettuUsage.figures.none', 'No usage')
        }
        onSelect={() => onSelectMetric('cost')}
      />

      <div className="tavro-u-fig">
        <span className="flex h-[18px] items-center justify-between gap-2 text-xs">
          <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
            <Database className="size-3.5" aria-hidden="true" />
            <span>{t('kettuUsage.figures.cache', 'From cache')}</span>
          </span>
          <span className="truncate text-[11px] text-muted-foreground tabular-nums">
            {hoverPart && totalParts > 0 ? (
              <b className="font-medium text-foreground">
                {formatCompactNumber(kpis.parts[hoverPart])} ·{' '}
                {Math.round((kpis.parts[hoverPart] / totalParts) * 100)}%
              </b>
            ) : kpis.cacheShare !== null ? (
              t('kettuUsage.figures.tokenMix', 'Token mix')
            ) : null}
          </span>
        </span>
        <strong
          className={`mt-1.5 truncate text-[25px] leading-8 font-semibold tabular-nums ${
            kpis.cacheShare !== null ? 'text-foreground' : 'text-muted-foreground/45'
          }`}
        >
          {kpis.cacheShare !== null ? `${Math.round(kpis.cacheShare * 100)}%` : '—'}
        </strong>
        <div
          className="mt-2 flex h-9 flex-col justify-end gap-2"
          onPointerLeave={() => setHoverPart(null)}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-[11px] text-muted-foreground">
            {visibleParts.map((part) => (
              <span
                key={part.key}
                className="inline-flex items-center gap-1 transition-opacity"
                style={{ opacity: hoverPart && hoverPart !== part.key ? 0.35 : 1 }}
                onPointerEnter={() => setHoverPart(part.key)}
              >
                <i
                  className="size-1.5 rounded-[2px]"
                  style={{ background: KETTU_TOKEN_PART_COLORS[part.key] }}
                />
                {part.label}
              </span>
            ))}
          </div>
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-[3px] bg-muted/60">
            {visibleParts.map((part) => (
              <i
                key={part.key}
                className="min-w-[2px] transition-opacity"
                style={{
                  flexGrow: kpis.parts[part.key],
                  background: KETTU_TOKEN_PART_COLORS[part.key],
                  opacity: hoverPart && hoverPart !== part.key ? 0.35 : 1
                }}
                onPointerEnter={() => setHoverPart(part.key)}
              />
            ))}
          </div>
        </div>
        <span className="mt-2 truncate text-xs text-muted-foreground tabular-nums">
          {totalParts > 0
            ? t('kettuUsage.figures.cacheDetail', 'Read {{read}} · Write {{write}}', {
                read: formatCompactNumber(kpis.parts.cacheRead),
                write: formatCompactNumber(kpis.parts.cacheWrite)
              })
            : t('kettuUsage.figures.none', 'No usage')}
        </span>
      </div>
    </section>
  )
}
