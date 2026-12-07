import React from 'react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { hasUsageData } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import {
  getProviderUsageErrorMessage,
  getProviderUsageStatusLabel
} from '../../../../../shared/agent-usage/status-copy/usage-error-copy'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  buildQuotaCardGroups,
  type QuotaCardGroup,
  type QuotaCardMetric
} from './provider-quota-card-groups'
import { usageBarClass, type UsageHealthTone } from './usage-health-tone'
import { formatResetsInCaption } from './usage-reset-caption'

const VALUE_TONE_CLASS: Record<UsageHealthTone, string> = {
  healthy: 'text-foreground',
  warning: 'text-amber-600 dark:text-amber-400',
  urgent: 'text-red-600 dark:text-red-400'
}

function modelGroupAccentDotClass(title: string): string {
  const lower = title.toLowerCase()
  if (lower.includes('gemini')) {
    return 'bg-sky-500 dark:bg-sky-400'
  }
  if (lower.includes('claude') || lower.includes('gpt')) {
    return 'bg-amber-500 dark:bg-amber-400'
  }
  if (lower.includes('pro')) {
    return 'bg-violet-500 dark:bg-violet-400'
  }
  if (lower.includes('flash')) {
    return 'bg-teal-500 dark:bg-teal-400'
  }
  return 'bg-foreground/50'
}

function MetricCell({
  metric,
  now,
  intlLocale,
  t
}: {
  metric: QuotaCardMetric
  now: number
  intlLocale: string
  t: ReturnType<typeof useTranslate>
}): React.JSX.Element {
  const resetCaption = formatResetsInCaption(metric.resetsAt, now, intlLocale, t)
  const isDepleted = metric.remainingPercent <= 0

  return (
    <div
      title={metric.rawLabel}
      className={cn('min-w-0 px-3 py-2 transition-colors', isDepleted && 'bg-red-500/[0.04]')}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-3xs font-medium text-muted-foreground">{metric.label}</span>
        <span
          className={cn(
            'text-[18px] font-semibold leading-none tracking-tight tabular-nums',
            VALUE_TONE_CLASS[metric.tone]
          )}
        >
          {metric.remainingPercent}
          <span className="ml-0.5 text-3xs font-medium text-muted-foreground">%</span>
        </span>
      </div>

      <div
        aria-hidden
        className={cn(
          'mt-2 h-[3px] w-full overflow-hidden rounded-full',
          isDepleted ? 'bg-red-500/20' : 'bg-border/65'
        )}
      >
        {!isDepleted ? (
          <div
            className={cn(
              'h-full rounded-full transition-all duration-300',
              usageBarClass(metric.usedPercent, 'health')
            )}
            style={{ width: `${metric.remainingPercent}%` }}
          />
        ) : null}
      </div>

      {resetCaption ? (
        <div
          data-quota-metric-reset=""
          className={cn(
            'mt-1.5 truncate text-3xs leading-tight tabular-nums',
            metric.tone === 'urgent' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'
          )}
        >
          {resetCaption}
        </div>
      ) : null}
    </div>
  )
}

export function ProviderQuotaMetricsGrid({
  limits,
  now
}: {
  limits: ProviderRateLimits
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()

  if (!hasUsageData(limits)) {
    if (limits.status === 'fetching') {
      return (
        <div className="py-2 text-2xs text-muted-foreground">
          {t('t3Providers.refreshing', '正在刷新…')}
        </div>
      )
    }
    const statusLabel = getProviderUsageStatusLabel(limits, t)
    const message = getProviderUsageErrorMessage(limits, t)
    return (
      <div className="space-y-0.5 py-1 text-2xs" title={limits.error ?? undefined}>
        <div className="font-medium text-foreground/85">{statusLabel}</div>
        {message && message !== statusLabel ? (
          <div className="text-muted-foreground">{message}</div>
        ) : null}
      </div>
    )
  }

  const groups: QuotaCardGroup[] = buildQuotaCardGroups(limits, t)

  return (
    <div className="space-y-2.5">
      {groups.map((group) => {
        const hasUrgent = group.metrics.some((m) => m.tone === 'urgent')
        const isTwoCol = group.metrics.length > 1
        const ledger = (
          <div
            className={cn(
              'grid overflow-hidden rounded-lg border border-border/70 bg-muted/[0.22]',
              isTwoCol ? 'grid-cols-2 divide-x divide-border/60' : 'grid-cols-1'
            )}
          >
            {group.metrics.map((metric) => (
              <MetricCell
                key={metric.key}
                metric={metric}
                now={now}
                intlLocale={intlLocale}
                t={t}
              />
            ))}
          </div>
        )

        if (!group.title) {
          return <div key={group.id}>{ledger}</div>
        }

        return (
          <div key={group.id} data-quota-model-group={group.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-2xs font-semibold tracking-tight text-foreground/85">
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    modelGroupAccentDotClass(group.title)
                  )}
                />
                <span className="truncate">{group.title}</span>
              </span>
              {hasUrgent ? (
                <span className="shrink-0 rounded-full bg-red-500/12 px-1.5 py-px text-3xs font-medium text-red-600 dark:text-red-400">
                  {t('modelRoute.quotaDepletedShort', '额度紧张')}
                </span>
              ) : null}
            </div>
            {ledger}
          </div>
        )
      })}
      {limits.status === 'error' ? (
        <div className="text-3xs text-muted-foreground" title={limits.error ?? undefined}>
          {t(
            'auto.components.status.bar.tooltip.a9a318b7a3',
            'Refresh failed — showing cached data'
          )}
        </div>
      ) : null}
    </div>
  )
}
