import React, { useMemo } from 'react'
import { UserRound } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { buildFlatQuotaMetrics } from '@/components/status-bar/usage/provider-quota-flat-metrics'
import { selectProviderQuotaRingPair } from '@/components/status-bar/usage/ProviderQuotaRing'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import { resolveQuotaVisualTier } from '@/components/status-bar/usage/quota-visual-spec'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'
import { isWeeklyQuotaMetric, LOW_QUOTA_THRESHOLD_PERCENT } from './sidebar-account-weekly-quota'

export { LOW_QUOTA_THRESHOLD_PERCENT }
export const ACCOUNT_LIST_VISIBLE_CARDS = 4
export const ACCOUNT_LIST_GAP_PX = 6
export const ACCOUNT_CARD_FALLBACK_HEIGHT_PX = 96

export function splitAccountDisplay(label: string): { primary: string; email: string | null } {
  const trimmed = label.trim()
  const parenMatch = /^(.+?)\s*\(([^()\s]+@[^()\s]+)\)$/.exec(trimmed)
  if (parenMatch) {
    return { primary: parenMatch[1]!.trim(), email: parenMatch[2]!.trim() }
  }
  const atIndex = trimmed.indexOf('@')
  if (atIndex > 0) {
    return { primary: trimmed.slice(0, atIndex), email: trimmed }
  }
  return { primary: trimmed, email: null }
}

export function resolvePrimaryRemainingPercent(rateLimits: ProviderRateLimits): number | null {
  const pair = selectProviderQuotaRingPair(rateLimits)
  if (!pair.hasReading) {
    return null
  }
  const primaryUsed = pair.outerUsedPercent ?? pair.innerUsedPercent
  if (primaryUsed === null) {
    return null
  }
  return Math.max(0, Math.min(100, Math.round(100 - primaryUsed)))
}

export function tierBarClass(remainingPercent: number | null): string {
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

/** With 4 or fewer accounts expand naturally; above 4 cap the list at exactly four cards. */
export function resolveAccountListMaxHeight(
  count: number,
  measuredFourCardHeight: number | null = null
): number | null {
  if (count <= ACCOUNT_LIST_VISIBLE_CARDS) {
    return null
  }
  const fourCardHeight =
    measuredFourCardHeight && measuredFourCardHeight > 0
      ? measuredFourCardHeight
      : ACCOUNT_LIST_VISIBLE_CARDS * ACCOUNT_CARD_FALLBACK_HEIGHT_PX +
        (ACCOUNT_LIST_VISIBLE_CARDS - 1) * ACCOUNT_LIST_GAP_PX
  return Math.ceil(fourCardHeight)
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

export function AccountQuotaBars({
  rateLimits,
  now,
  maxItems = 3,
  className
}: {
  rateLimits: ProviderRateLimits
  now: number
  maxItems?: number
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const locale = useIntlLocale()
  const metrics = useMemo(
    () => buildFlatQuotaMetrics(rateLimits, t, maxItems),
    [rateLimits, t, maxItems]
  )
  if (metrics.length === 0) {
    return null
  }
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {metrics.map((metric) => {
        const pct =
          metric.remainingPercent === null
            ? null
            : Math.max(0, Math.min(100, Math.round(metric.remainingPercent)))
        const resetCaption = formatResetsInCaption(metric.resetsAt, now, locale, t)
        const isWeekly = isWeeklyQuotaMetric(metric)
        const weeklyExhausted = isWeekly && pct !== null && pct <= 0
        const weeklyLow = isWeekly && pct !== null && pct > 0 && pct <= LOW_QUOTA_THRESHOLD_PERCENT
        const valueClass = weeklyExhausted
          ? 'font-semibold text-destructive'
          : weeklyLow
            ? 'font-semibold text-status-warning-text'
            : ''
        const barClass = weeklyExhausted
          ? 'bg-destructive/45'
          : weeklyLow
            ? 'bg-status-warning'
            : tierBarClass(pct)
        const barWidth = weeklyLow && pct !== null ? Math.max(2, pct) : (pct ?? 0)
        return (
          <div
            key={metric.key}
            data-quota-metric={isWeekly ? 'weekly' : undefined}
            data-weekly-quota-tone={weeklyExhausted ? 'exhausted' : weeklyLow ? 'low' : undefined}
            className="flex flex-col gap-0.5"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] leading-4 text-muted-foreground">
              <span className="min-w-0 truncate" title={metric.rawLabel}>
                {metric.label}
              </span>
              <span className={cn('shrink-0 tabular-nums', valueClass)}>
                {pct !== null ? `${pct}%` : '—'}
                {resetCaption ? ` · ${resetCaption}` : ''}
              </span>
            </div>
            <div
              data-weekly-quota-track={weeklyExhausted ? 'exhausted' : undefined}
              className={cn(
                'h-[3px] w-full overflow-hidden rounded-full',
                weeklyExhausted
                  ? 'bg-destructive/15 dark:bg-destructive/20'
                  : 'bg-foreground/10 dark:bg-white/10'
              )}
            >
              <div
                className={cn('h-full rounded-full transition-all', barClass)}
                style={{ width: `${barWidth}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
