import React, { useMemo } from 'react'
import { Check, PlusCircle, RefreshCw, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  buildQuotaCardGroups,
  type QuotaCardMetric
} from '@/components/status-bar/usage/provider-quota-card-groups'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import { resolveQuotaVisualTier } from '@/components/status-bar/usage/quota-visual-spec'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'

function buildFlatQuotaMetrics(
  limits: ProviderRateLimits,
  t: ReturnType<typeof useTranslate>,
  maxItems = 3
): QuotaCardMetric[] {
  const groups = buildQuotaCardGroups(limits, t)
  const flattened = groups.flatMap((group) =>
    group.metrics.map((metric) => ({
      metric,
      label: group.title ? `${group.title} · ${metric.label}` : metric.label
    }))
  )
  const labelCounts = new Map<string, number>()
  for (const item of flattened) {
    labelCounts.set(item.label, (labelCounts.get(item.label) ?? 0) + 1)
  }
  return flattened.slice(0, maxItems).map((item) => {
    const resolvedLabel =
      (labelCounts.get(item.label) ?? 0) > 1 && item.metric.rawLabel
        ? item.metric.rawLabel
        : item.label
    return resolvedLabel === item.metric.label
      ? item.metric
      : { ...item.metric, label: resolvedLabel }
  })
}

function tierBarClass(remainingPercent: number | null): string {
  const tier = resolveQuotaVisualTier(remainingPercent)
  if (tier === 'green') {
    return 'bg-status-success'
  }
  if (tier === 'amber') {
    return 'bg-amber-500'
  }
  if (tier === 'low' || tier === 'critical-dashed') {
    return 'bg-destructive'
  }
  return 'bg-muted-foreground/40'
}

export function AccountAvatar({
  entry,
  size = 'md'
}: {
  entry: Pick<ProviderQuotaAccountEntry, 'label' | 'avatarUrl'>
  size?: 'sm' | 'md'
}): React.JSX.Element {
  const sizeClass = size === 'sm' ? 'size-6 text-[11px]' : 'size-8 text-xs'
  if (entry.avatarUrl) {
    return (
      <img
        src={entry.avatarUrl}
        alt=""
        className={cn('shrink-0 rounded-full object-cover ring-1 ring-border/70', sizeClass)}
      />
    )
  }
  const initial = entry.label.trim().charAt(0).toUpperCase()
  return (
    <span
      aria-hidden
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full bg-sky-500/15 font-semibold text-sky-700 ring-1 ring-border/60 dark:text-sky-300',
        sizeClass
      )}
    >
      {initial || <UserRound className="size-3.5" />}
    </span>
  )
}

function AccountQuotaBars({
  rateLimits,
  now
}: {
  rateLimits: ProviderRateLimits
  now: number
}): React.JSX.Element | null {
  const t = useTranslate()
  const locale = useIntlLocale()
  const metrics = useMemo(() => buildFlatQuotaMetrics(rateLimits, t, 3), [rateLimits, t])
  if (metrics.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-1.5 pl-9">
      {metrics.map((metric) => {
        const pct =
          metric.remainingPercent === null
            ? null
            : Math.max(0, Math.min(100, Math.round(metric.remainingPercent)))
        const resetCaption = formatResetsInCaption(metric.resetsAt, now, locale, t)
        return (
          <div key={metric.key} className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[11px] leading-4 text-muted-foreground">
              <span className="min-w-0 truncate" title={metric.rawLabel}>
                {metric.label}
              </span>
              <span className="shrink-0 tabular-nums">
                {pct !== null ? `${pct}%` : '—'}
                {resetCaption ? ` · ${resetCaption}` : ''}
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/10">
              <div
                className={cn('h-full rounded-full transition-all', tierBarClass(pct))}
                style={{ width: `${pct ?? 0}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function SidebarAccountPopoverCard({
  providers,
  activeProvider,
  providerAccounts,
  now,
  isRefreshing,
  isSwitching,
  onSelectProvider,
  onRefresh,
  onSwitchAccount,
  onAddAccount
}: {
  providers: readonly ProviderRateLimits[]
  activeProvider: ProviderRateLimits['provider']
  providerAccounts: readonly ProviderQuotaAccountEntry[]
  now: number
  isRefreshing: boolean
  isSwitching: boolean
  onSelectProvider: (provider: ProviderRateLimits['provider']) => void
  onRefresh: () => void
  onSwitchAccount: (provider: ProviderRateLimits['provider'], accountId: string) => void
  onAddAccount: (provider: ProviderRateLimits['provider']) => void
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <>
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="text-[14px] font-semibold text-foreground">
          {t('sidebar.accountSwitcher.title', 'Switch Account')}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t('common.refresh', 'Refresh')}
          disabled={isRefreshing}
          onClick={onRefresh}
        >
          <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} aria-hidden />
        </Button>
      </div>

      {providers.length > 1 ? (
        <div className="mb-2.5 flex items-center gap-1 rounded-lg bg-muted/70 p-0.5">
          {providers.map((p) => {
            const active = p.provider === activeProvider
            return (
              <button
                key={p.provider}
                type="button"
                onClick={() => onSelectProvider(p.provider)}
                className={cn(
                  'flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {getProviderDisplayName(p.provider)}
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="scrollbar-sleek flex max-h-72 flex-col gap-1.5 overflow-y-auto">
        {providerAccounts.map((entry) => {
          const clickable = !entry.isActive && entry.canSwitch !== false && !isSwitching
          return (
            <div
              key={entry.id}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={() => {
                if (clickable) {
                  onSwitchAccount(activeProvider, entry.id)
                }
              }}
              onKeyDown={(event) => {
                if (clickable && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  onSwitchAccount(activeProvider, entry.id)
                }
              }}
              className={cn(
                'flex flex-col gap-2 rounded-xl border px-2.5 py-2 transition-colors',
                entry.isActive
                  ? 'border-sky-500/30 bg-sky-500/10'
                  : clickable
                    ? 'cursor-pointer border-transparent hover:border-border/80 hover:bg-accent/60'
                    : 'border-transparent'
              )}
            >
              <div className="flex items-center gap-2.5">
                <AccountAvatar entry={entry} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate text-[13px] font-semibold text-foreground">
                      {entry.label || getProviderDisplayName(activeProvider)}
                    </span>
                    {entry.isActive ? (
                      <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-px text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {t('sidebar.accountSwitcher.active', 'Active')}
                      </span>
                    ) : null}
                  </div>
                  {entry.planType ? (
                    <div className="truncate text-[11.5px] text-muted-foreground">
                      {entry.planType}
                    </div>
                  ) : null}
                </div>
                {entry.isActive ? (
                  <Check
                    className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                    strokeWidth={2.25}
                    aria-hidden
                  />
                ) : null}
              </div>
              <AccountQuotaBars rateLimits={entry.rateLimits} now={now} />
            </div>
          )
        })}
      </div>

      <button
        type="button"
        onClick={() => onAddAccount(activeProvider)}
        className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
      >
        <PlusCircle className="size-3.5" aria-hidden />
        <span>
          {t('sidebar.accountSwitcher.addAccount', 'Add {{provider}} Account', {
            provider: getProviderDisplayName(activeProvider)
          })}
        </span>
      </button>
    </>
  )
}
