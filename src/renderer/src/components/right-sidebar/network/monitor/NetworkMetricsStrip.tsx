import { useTranslate } from '@/i18n/use-translate'
import { formatDownloadRate } from './network-monitor-format'
import { stableDuration, type StableDuration } from './network-monitor-presentation'

function DurationText({
  duration,
  t
}: {
  duration: StableDuration
  t: ReturnType<typeof useTranslate>
}): React.JSX.Element {
  if (duration.kind === 'just-now') {
    return <>{t('components.rightSidebar.network.stableJustNow', 'Just now')}</>
  }
  if (duration.kind === 'minutes') {
    return (
      <>
        {t('components.rightSidebar.network.stableMinutes', '{{count}} min', {
          count: duration.count
        })}
      </>
    )
  }
  if (duration.kind === 'hours') {
    return (
      <>
        {duration.minutes > 0
          ? t('components.rightSidebar.network.stableHours', '{{hours}} h {{minutes}} m', {
              hours: duration.hours,
              minutes: duration.minutes
            })
          : t('components.rightSidebar.network.stableHoursOnly', '{{hours}} h', {
              hours: duration.hours
            })}
      </>
    )
  }
  if (duration.kind === 'days') {
    return (
      <>
        {t('components.rightSidebar.network.stableDays', '{{days}} d {{hours}} h', {
          days: duration.days,
          hours: duration.hours
        })}
      </>
    )
  }
  return <>—</>
}

function splitMetricUnit(formatted: string): { value: string; unit: string } {
  const match = /^([\d.,]+)\s*(.+)$/.exec(formatted.trim())
  if (!match) {
    return { value: formatted, unit: '' }
  }
  return { value: match[1]!, unit: match[2]! }
}

export function NetworkMetricsStrip({
  metricsValid,
  responseMs,
  downloadBytesPerSec,
  ipStableSince,
  effectiveNow
}: {
  metricsValid: boolean
  responseMs: number | null
  downloadBytesPerSec: number | undefined
  ipStableSince: number | undefined
  effectiveNow: number
}): React.JSX.Element {
  const t = useTranslate()
  const responseParts =
    metricsValid && typeof responseMs === 'number'
      ? splitMetricUnit(
          t('components.rightSidebar.network.milliseconds', '{{value}} ms', { value: responseMs })
        )
      : null
  const downloadParts = metricsValid
    ? splitMetricUnit(formatDownloadRate(downloadBytesPerSec))
    : null

  return (
    <div
      className="grid grid-cols-3 gap-2 border-b border-[var(--network-divider)] pt-2 pb-3.5"
      data-network-metrics-strip=""
    >
      <div className="min-w-0">
        <div className="truncate text-[11.5px] leading-4 text-[var(--network-text-secondary)]">
          {t('components.rightSidebar.network.metricResponseFull', 'Latency')}
        </div>
        <div
          className="mt-1 truncate text-[17px] font-semibold leading-[22px] text-[var(--network-text-primary)] tabular-nums"
          data-network-metric-response=""
        >
          {responseParts ? (
            <>
              <span>{responseParts.value}</span>
              {responseParts.unit && (
                <>
                  {' '}
                  <span className="text-[12px] font-[450] text-[var(--network-text-secondary)]">
                    {responseParts.unit}
                  </span>
                </>
              )}
            </>
          ) : (
            '—'
          )}
        </div>
      </div>

      <div className="min-w-0">
        <div className="truncate text-[11.5px] leading-4 text-[var(--network-text-secondary)]">
          {t('components.rightSidebar.network.metricDownloadFull', 'Download')}
        </div>
        <div
          className="mt-1 truncate text-[17px] font-semibold leading-[22px] text-[var(--network-text-primary)] tabular-nums"
          data-network-metric-download=""
        >
          {downloadParts ? (
            <>
              <span>{downloadParts.value}</span>
              {downloadParts.unit && (
                <>
                  {' '}
                  <span className="text-[12px] font-[450] text-[var(--network-text-secondary)]">
                    {downloadParts.unit}
                  </span>
                </>
              )}
            </>
          ) : (
            '—'
          )}
        </div>
      </div>

      <div className="min-w-0">
        <div className="truncate text-[11.5px] leading-4 text-[var(--network-text-secondary)]">
          {t('components.rightSidebar.network.metricIpStable', 'IP unchanged')}
        </div>
        <div
          className="mt-1 truncate text-[16px] font-semibold leading-[22px] text-[var(--network-text-primary)] tabular-nums"
          data-network-metric-stable=""
        >
          {metricsValid ? (
            <DurationText duration={stableDuration(ipStableSince, effectiveNow)} t={t} />
          ) : (
            '—'
          )}
        </div>
      </div>
    </div>
  )
}
