import React, { useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import {
  buildBoundedArcDashArray,
  resolveQuotaVisualTier,
  type QuotaVisualTier
} from './quota-visual-spec'
import { formatResetsInCaption } from './usage-reset-caption'

const TIER_TEXT: Record<QuotaVisualTier, string> = {
  green: 'text-status-success',
  amber: 'text-status-warning-text',
  low: 'text-destructive',
  'critical-dashed': 'text-destructive',
  depleted: 'text-muted-foreground',
  failed: 'text-muted-foreground'
}

function MetricRow({ metric, now }: { metric: QuotaCardMetric; now: number }): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const tier = resolveQuotaVisualTier(metric.remainingPercent)
  const isLow = tier === 'low' || tier === 'critical-dashed'
  const isDepleted = tier === 'depleted'
  const resetCaption = formatResetsInCaption(metric.resetsAt, now, locale, t)

  return (
    <div
      data-quota-metric={metric.key}
      data-quota-tier={tier}
      className={cn(
        'flex min-w-0 items-center gap-3 rounded-lg px-3 py-2.5',
        (isLow || isDepleted) && 'bg-destructive/5'
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium">
          <span title={metric.rawLabel}>{metric.label}</span>
          {isLow || isDepleted ? (
            <span className="text-2xs text-destructive">
              {isDepleted
                ? t('statusBar.quotaPopover.exhausted', 'Exhausted')
                : t('statusBar.quotaPopover.lowQuota', 'Low quota')}
            </span>
          ) : null}
        </div>
        <div
          data-quota-metric-reset=""
          className="mt-0.5 text-2xs tabular-nums text-muted-foreground"
        >
          {resetCaption ?? t('statusBar.quotaPopover.resetUnknown', 'Reset time unavailable')}
        </div>
      </div>
      <div
        aria-label={t('statusBar.quotaPopover.remainingPercent', '{{percent}}% remaining', {
          percent: metric.remainingPercent
        })}
        className={cn(
          'flex shrink-0 items-center gap-2 text-sm font-semibold tabular-nums',
          TIER_TEXT[tier]
        )}
      >
        <span>{metric.remainingPercent}%</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-6 -rotate-90"
          fill="none"
          strokeWidth="2.5"
        >
          <circle cx="12" cy="12" r="9" className="stroke-border" />
          {metric.remainingPercent > 0 ? (
            <circle
              cx="12"
              cy="12"
              r="9"
              pathLength="100"
              stroke="currentColor"
              strokeLinecap={tier === 'critical-dashed' ? 'butt' : 'round'}
              strokeDasharray={
                tier === 'critical-dashed'
                  ? buildBoundedArcDashArray(metric.remainingPercent, 100, 3, 2)
                  : '100 100'
              }
              strokeDashoffset={tier === 'critical-dashed' ? 0 : 100 - metric.remainingPercent}
              className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
            />
          ) : null}
        </svg>
      </div>
    </div>
  )
}

function MetricGroups({
  groups,
  now
}: {
  groups: readonly QuotaCardGroup[]
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="space-y-4 px-4 py-3">
      {groups.map((group) => (
        <section key={group.id} data-quota-model-group={group.id} className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 px-3 pb-1">
            <span className="min-w-0 text-xs font-semibold">
              {group.title ?? t('statusBar.quotaPopover.quota', 'Quota')}
            </span>
            <span className="shrink-0 text-2xs text-muted-foreground">
              {t('statusBar.quotaPopover.remaining', 'Remaining')}
            </span>
          </div>
          {group.metrics.map((metric) => (
            <MetricRow key={metric.key} metric={metric} now={now} />
          ))}
        </section>
      ))}
    </div>
  )
}

export function ProviderQuotaMetricRows({
  limits,
  now,
  selectedGroup: controlledGroup,
  onSelectedGroupChange
}: {
  limits: ProviderRateLimits
  now: number
  selectedGroup?: string
  onSelectedGroupChange?: (group: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [uncontrolledGroup, setUncontrolledGroup] = useState('overview')
  const selectedGroup = controlledGroup ?? uncontrolledGroup
  const setSelectedGroup = onSelectedGroupChange ?? setUncontrolledGroup
  const groups = buildQuotaCardGroups(limits, t)

  if (!hasUsageData(limits)) {
    const statusLabel =
      limits.status === 'fetching'
        ? t('t3Providers.refreshing', 'Refreshing…')
        : getProviderUsageStatusLabel(limits, t)
    const message = limits.status === 'fetching' ? null : getProviderUsageErrorMessage(limits, t)
    return (
      <div role="status" className="space-y-1 px-4 py-5 text-xs" title={limits.error ?? undefined}>
        <div className="font-medium">{statusLabel}</div>
        {message && message !== statusLabel ? (
          <div className="text-muted-foreground">{message}</div>
        ) : null}
      </div>
    )
  }

  const tabs = [
    { id: 'overview', title: t('statusBar.quotaPopover.overview', 'Overview'), groups },
    ...groups.map((group) => ({
      id: group.id,
      title: group.title ?? t('statusBar.quotaPopover.quota', 'Quota'),
      groups: [group]
    }))
  ]
  const selectedTab = tabs.some((tab) => tab.id === selectedGroup) ? selectedGroup : 'overview'

  return (
    <div>
      {groups.length > 1 ? (
        <Tabs value={selectedTab} onValueChange={setSelectedGroup} spacing="none">
          <div className="overflow-x-auto border-b border-border px-4 scrollbar-sleek">
            <TabsList
              variant="line"
              size="compact-line"
              aria-label={t('statusBar.quotaPopover.modelPools', 'Quota pools')}
            >
              {tabs.map((tab) => (
                <TabsTrigger key={tab.id} value={tab.id}>
                  {tab.title}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {tabs.map((tab) => (
            <TabsContent key={tab.id} value={tab.id}>
              <MetricGroups groups={tab.groups} now={now} />
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <MetricGroups groups={groups} now={now} />
      )}
      {limits.status === 'error' ? (
        <div
          role="status"
          className="px-4 pb-3 text-2xs text-muted-foreground"
          title={limits.error ?? undefined}
        >
          {t(
            'auto.components.status.bar.tooltip.a9a318b7a3',
            'Refresh failed — showing cached data'
          )}
        </div>
      ) : null}
    </div>
  )
}
