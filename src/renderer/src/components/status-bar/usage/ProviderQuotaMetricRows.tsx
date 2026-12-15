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
import { formatLocalizedResetDuration, formatResetsInCaption } from './usage-reset-caption'

const TIER_TEXT: Record<QuotaVisualTier, string> = {
  green: 'text-status-success',
  amber: 'text-status-warning-text',
  low: 'text-destructive',
  'critical-dashed': 'text-destructive',
  depleted: 'text-muted-foreground',
  failed: 'text-muted-foreground'
}

const TIER_BAR_FILL: Record<QuotaVisualTier, string> = {
  green: 'bg-status-success',
  amber: 'bg-status-warning',
  low: 'bg-destructive',
  'critical-dashed': '',
  depleted: '',
  failed: ''
}

function QuotaRingIcon({
  remainingPercent,
  tier,
  sizeClass
}: {
  remainingPercent: number
  tier: QuotaVisualTier
  sizeClass: string
}): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={cn('-rotate-90', sizeClass)}
      fill="none"
      strokeWidth="2.5"
    >
      <circle cx="12" cy="12" r="9" className="stroke-border" />
      {remainingPercent > 0 ? (
        <circle
          cx="12"
          cy="12"
          r="9"
          pathLength="100"
          stroke="currentColor"
          strokeLinecap={tier === 'critical-dashed' ? 'butt' : 'round'}
          strokeDasharray={
            tier === 'critical-dashed'
              ? buildBoundedArcDashArray(remainingPercent, 100, 3, 2)
              : '100 100'
          }
          strokeDashoffset={tier === 'critical-dashed' ? 0 : 100 - remainingPercent}
          className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
        />
      ) : null}
    </svg>
  )
}

function OverviewMetricRow({
  metric,
  now
}: {
  metric: QuotaCardMetric
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const tier = resolveQuotaVisualTier(metric.remainingPercent)
  const isLow = tier === 'low' || tier === 'critical-dashed'
  const isDepleted = tier === 'depleted'
  const resetCaption = formatResetsInCaption(metric.resetsAt, now, locale, t)
  const resetLabel =
    resetCaption ?? t('statusBar.quotaPopover.resetUnknown', 'Reset time unavailable')
  const compactResetLabel =
    metric.resetsAt != null
      ? (formatLocalizedResetDuration(metric.resetsAt, now, locale) ?? resetLabel)
      : resetLabel

  return (
    <div
      data-quota-metric={metric.key}
      data-quota-tier={tier}
      className={cn(
        'flex min-w-0 items-center justify-between gap-1 rounded-md px-1.5 py-1.5',
        (isLow || isDepleted) && 'bg-destructive/5'
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-2xs font-medium">
          <span className="min-w-0 wrap-anywhere whitespace-normal" title={metric.rawLabel}>
            {metric.label}
          </span>
          {isLow || isDepleted ? (
            <span className="shrink-0 text-2xs text-destructive">
              {isDepleted
                ? t('statusBar.quotaPopover.exhausted', 'Exhausted')
                : t('statusBar.quotaPopover.lowQuota', 'Low quota')}
            </span>
          ) : null}
        </div>
        <div
          data-quota-metric-reset=""
          title={resetLabel}
          className="mt-0.5 truncate text-2xs tabular-nums text-muted-foreground"
        >
          {compactResetLabel}
        </div>
      </div>
      <div
        aria-label={t('statusBar.quotaPopover.remainingPercent', '{{percent}}% remaining', {
          percent: metric.remainingPercent
        })}
        className={cn(
          'flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums',
          TIER_TEXT[tier]
        )}
      >
        <span>{metric.remainingPercent}%</span>
        <QuotaRingIcon remainingPercent={metric.remainingPercent} tier={tier} sizeClass="size-5" />
      </div>
    </div>
  )
}

function OverviewMetricGrid({
  groups,
  now,
  onSelectGroup
}: {
  groups: readonly QuotaCardGroup[]
  now: number
  onSelectGroup: (groupId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="@container px-4 py-3">
      <div data-quota-overview-grid="" className="grid grid-cols-1 gap-2 @[340px]:grid-cols-2">
        {groups.map((group) => {
          const groupTitle = group.title ?? t('statusBar.quotaPopover.quota', 'Quota')
          return (
            <button
              key={group.id}
              type="button"
              data-quota-model-group={group.id}
              onClick={() => onSelectGroup(group.id)}
              className="flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border border-border bg-card p-2 text-left transition-colors hover:border-foreground/20 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex w-full items-baseline justify-between gap-2 border-b border-border/65 px-1 pb-1.5">
                <span
                  className="min-w-0 wrap-anywhere whitespace-normal text-xs font-semibold text-foreground"
                  title={groupTitle}
                >
                  {groupTitle}
                </span>
                <span className="shrink-0 text-2xs text-muted-foreground">
                  {t('statusBar.quotaPopover.remaining', 'Remaining')}
                </span>
              </div>
              <div className="flex w-full flex-col gap-1">
                {group.metrics.map((metric) => (
                  <OverviewMetricRow key={metric.key} metric={metric} now={now} />
                ))}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function MetricProgressCard({
  metric,
  now
}: {
  metric: QuotaCardMetric
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const tier = resolveQuotaVisualTier(metric.remainingPercent)
  const isLow = tier === 'low' || tier === 'critical-dashed'
  const isDepleted = tier === 'depleted'
  const resetCaption = formatResetsInCaption(metric.resetsAt, now, locale, t)
  const resetLabel =
    resetCaption ?? t('statusBar.quotaPopover.resetUnknown', 'Reset time unavailable')
  const clampedPercent = Math.max(0, Math.min(100, metric.remainingPercent))
  const barWidth =
    tier === 'critical-dashed' && clampedPercent > 0 ? Math.max(clampedPercent, 10) : clampedPercent

  return (
    <div
      data-quota-metric={metric.key}
      data-quota-tier={tier}
      className={cn(
        'flex min-w-0 flex-col rounded-lg border bg-card p-2.5',
        isLow || isDepleted ? 'border-destructive/25 bg-destructive/5' : 'border-border'
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs font-medium">
          <span className="min-w-0 wrap-anywhere whitespace-normal" title={metric.rawLabel}>
            {metric.label}
          </span>
          {isLow || isDepleted ? (
            <span className="shrink-0 text-2xs text-destructive">
              {isDepleted
                ? t('statusBar.quotaPopover.exhausted', 'Exhausted')
                : t('statusBar.quotaPopover.lowQuota', 'Low quota')}
            </span>
          ) : null}
        </div>
        <span
          aria-label={t('statusBar.quotaPopover.remainingPercent', '{{percent}}% remaining', {
            percent: metric.remainingPercent
          })}
          className={cn('shrink-0 text-sm font-bold tabular-nums', TIER_TEXT[tier])}
        >
          {metric.remainingPercent}%
        </span>
      </div>
      <div
        aria-hidden="true"
        className="my-2 h-1.5 w-full overflow-hidden rounded-full bg-border/85"
      >
        {clampedPercent > 0 ? (
          <div
            className={cn(
              'h-full transition-[width] duration-300 motion-reduce:transition-none',
              tier === 'critical-dashed' ? 'rounded-none' : 'rounded-full',
              TIER_BAR_FILL[tier]
            )}
            style={
              tier === 'critical-dashed'
                ? {
                    width: `${barWidth}%`,
                    backgroundImage:
                      'repeating-linear-gradient(90deg, var(--destructive) 0 4px, transparent 4px 6px)'
                  }
                : { width: `${barWidth}%` }
            }
          />
        ) : null}
      </div>
      <div
        data-quota-metric-reset=""
        title={resetLabel}
        className="truncate text-2xs tabular-nums text-muted-foreground"
      >
        {resetLabel}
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
  return (
    <div className="@container space-y-3 px-4 py-2.5">
      {groups.map((group) => (
        <section
          key={group.id}
          data-quota-model-group={group.id}
          data-quota-progress-grid=""
          className={cn(
            'grid grid-cols-1 gap-2',
            group.metrics.length > 1 && '@[340px]:grid-cols-2'
          )}
        >
          {group.metrics.map((metric) => (
            <MetricProgressCard key={metric.key} metric={metric} now={now} />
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
              {tab.id === 'overview' ? (
                <OverviewMetricGrid
                  groups={tab.groups}
                  now={now}
                  onSelectGroup={setSelectedGroup}
                />
              ) : (
                <MetricGroups groups={tab.groups} now={now} />
              )}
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
