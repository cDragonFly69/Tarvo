import React from 'react'
import { Check, Crown } from 'lucide-react'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getDisplayedUsagePercentage } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  getUsageWindowSections,
  hasUsageData,
  WEEKLY_WINDOW_MINUTES
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getProviderUsageStatusLabel } from '../../../../../shared/agent-usage/status-copy/usage-error-copy'
import {
  resolveProviderTierBadge,
  type ProviderTierBadge
} from '@/components/native-chat/session/options/controls/provider-source-account-presentation'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'
import { formatAccountIdentity } from './provider-quota-card-groups'
import { resolveQuotaVisualTier } from './quota-visual-spec'

const FIVE_HOUR_MINUTES = 300

const PLAN_BADGE_CLASSES: Record<ProviderTierBadge['variant'], string> = {
  ultra: 'border-amber-600/35 text-amber-700 dark:border-amber-400/35 dark:text-amber-300',
  pro: 'border-border text-muted-foreground',
  plus: 'border-teal-600/35 text-teal-700 dark:border-emerald-400/35 dark:text-emerald-300',
  team: 'border-sky-600/35 text-sky-700 dark:border-sky-400/35 dark:text-sky-300',
  free: 'border-border/80 font-medium text-muted-foreground'
}

function OfficialPlanPill({ badge }: { badge: ProviderTierBadge }): React.JSX.Element {
  return (
    <span
      data-quota-plan-tier={badge.variant}
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-[5px] border bg-transparent px-1.5 py-[2px] text-3xs leading-none font-semibold tracking-wider',
        PLAN_BADGE_CLASSES[badge.variant]
      )}
    >
      {badge.variant === 'ultra' ? <Crown aria-hidden className="size-2.5 stroke-[2.1]" /> : null}
      <span>{badge.label}</span>
    </span>
  )
}

export function quotaPercentToneClass(remainingPercent: number): string {
  const tier = resolveQuotaVisualTier(remainingPercent, false)
  if (tier === 'depleted' || tier === 'critical-dashed') {
    return 'text-destructive'
  }
  if (tier === 'low' || tier === 'amber') {
    return 'text-chat-warning'
  }
  return 'text-status-success'
}

export function extractAccountWindowPercents(
  limits: ProviderRateLimits,
  preferredGroupId?: string
): {
  fiveHour: number | null
  weekly: number | null
} {
  if (limits.status === 'unavailable' || !hasUsageData(limits)) {
    return { fiveHour: null, weekly: null }
  }
  if (limits.provider === 'antigravity' && limits.buckets && limits.buckets.length > 0) {
    const normalizedGroup = preferredGroupId?.toLowerCase() ?? ''
    const wantsClaude = normalizedGroup.includes('claude') || normalizedGroup.includes('gpt')
    const matched = limits.buckets.filter((bucket) => {
      const lower = bucket.name.toLowerCase()
      return wantsClaude
        ? lower.includes('claude') || lower.includes('gpt')
        : lower.includes('gemini')
    })
    const pool = matched.length > 0 ? matched : limits.buckets
    const fiveHourBucket =
      pool.find(
        (bucket) =>
          bucket.windowMinutes === FIVE_HOUR_MINUTES || bucket.name.toLowerCase().includes('5h')
      ) ??
      pool.find(
        (bucket) => bucket.windowMinutes > 0 && bucket.windowMinutes < WEEKLY_WINDOW_MINUTES
      )
    const weeklyBucket = pool.find(
      (bucket) =>
        bucket.windowMinutes >= WEEKLY_WINDOW_MINUTES ||
        bucket.name.toLowerCase().includes('weekly') ||
        bucket.name.toLowerCase().includes('7d')
    )
    return {
      fiveHour: fiveHourBucket
        ? getDisplayedUsagePercentage(fiveHourBucket.usedPercent, 'remaining')
        : null,
      weekly: weeklyBucket
        ? getDisplayedUsagePercentage(weeklyBucket.usedPercent, 'remaining')
        : null
    }
  }
  const sections = getUsageWindowSections(limits)
  const sessionSection = sections.find((section) => section.kind === 'session' && section.window)
  const weeklySection = sections.find((section) => section.kind === 'weekly' && section.window)
  return {
    fiveHour: sessionSection?.window
      ? getDisplayedUsagePercentage(sessionSection.window.usedPercent, 'remaining')
      : null,
    weekly: weeklySection?.window
      ? getDisplayedUsagePercentage(weeklySection.window.usedPercent, 'remaining')
      : null
  }
}

export function ProviderQuotaAccountSummaryHeader({
  account,
  switching
}: {
  account: ProviderQuotaAccountEntry
  switching: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const identity = formatAccountIdentity(account, t('statusBar.quotaPopover.account', 'Account'))
  const tierBadge = resolveProviderTierBadge(account.planType ?? account.rateLimits.planType)
  return (
    <div className="mx-4 mb-3 flex items-center gap-2.5 rounded-lg bg-muted/50 p-2.5">
      <TavroProfileAvatar
        name={identity.label}
        avatarUrl={account.avatarUrl}
        className="size-8 shrink-0 bg-secondary text-xs text-secondary-foreground"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-medium" title={identity.label}>
            {identity.label}
          </span>
          {tierBadge ? <OfficialPlanPill badge={tierBadge} /> : null}
        </div>
        <div className="mt-0.5 text-2xs text-muted-foreground">
          {switching
            ? t('statusBar.quotaPopover.switching', 'Switching…')
            : account.isActive
              ? t('statusBar.quotaPopover.currentAccount', 'Currently in use')
              : t('statusBar.quotaPopover.viewingAccount', 'Viewing only')}
        </div>
      </div>
    </div>
  )
}

export function ProviderQuotaAccountsOverviewList({
  accounts,
  viewedAccountId,
  preferredGroupId,
  poolLabel,
  onViewAccount
}: {
  accounts: readonly ProviderQuotaAccountEntry[]
  viewedAccountId: string
  preferredGroupId?: string
  poolLabel?: string
  onViewAccount: (accountId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const windowPair = t('statusBar.quotaPopover.windowPairShort', '5h / 7d')
  return (
    <div data-quota-accounts-overview="" className="border-t border-border">
      <div className="flex items-center justify-between bg-muted/25 px-4 py-1.5 text-3xs text-muted-foreground">
        <span className="font-medium">
          {t('statusBar.quotaPopover.allLoggedInAccounts', 'Signed-in accounts')}
        </span>
        <span className="tabular-nums">
          {poolLabel ? `${poolLabel} · ${windowPair}` : windowPair}
        </span>
      </div>
      <div className="divide-y divide-border/60">
        {accounts.map((entry) => {
          const identity = formatAccountIdentity(
            entry,
            t('statusBar.quotaPopover.account', 'Account')
          )
          const tierBadge = resolveProviderTierBadge(entry.planType ?? entry.rateLimits.planType)
          const { fiveHour, weekly } = extractAccountWindowPercents(
            entry.rateLimits,
            preferredGroupId
          )
          const isViewed = entry.id === viewedAccountId
          const hasQuota = fiveHour !== null || weekly !== null
          return (
            <button
              key={entry.id}
              type="button"
              data-quota-account-row={entry.id}
              aria-pressed={isViewed}
              onClick={() => onViewAccount(entry.id)}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left transition-colors hover:bg-accent/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                isViewed && 'bg-accent/45'
              )}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="relative shrink-0">
                  <TavroProfileAvatar
                    name={identity.label}
                    avatarUrl={entry.avatarUrl}
                    className="size-6 bg-secondary text-3xs text-secondary-foreground"
                  />
                  {entry.isActive ? (
                    <span
                      aria-hidden
                      className="absolute -right-0.5 -bottom-0.5 grid size-3 place-items-center rounded-full border border-popover bg-status-success text-white"
                    >
                      <Check className="size-2 stroke-[3]" />
                    </span>
                  ) : null}
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span
                    className="truncate text-xs font-medium text-foreground"
                    title={identity.label}
                  >
                    {identity.label}
                  </span>
                  {tierBadge ? <OfficialPlanPill badge={tierBadge} /> : null}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-2xs tabular-nums">
                {hasQuota ? (
                  <>
                    {fiveHour !== null ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5">
                        <span className="text-3xs text-muted-foreground">
                          {t('statusBar.quotaPopover.fiveHourShort', '5h')}
                        </span>
                        <span className={cn('font-semibold', quotaPercentToneClass(fiveHour))}>
                          {fiveHour}%
                        </span>
                      </span>
                    ) : null}
                    {weekly !== null ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5">
                        <span className="text-3xs text-muted-foreground">
                          {t('statusBar.quotaPopover.weeklyShort', '7d')}
                        </span>
                        <span className={cn('font-semibold', quotaPercentToneClass(weekly))}>
                          {weekly}%
                        </span>
                      </span>
                    ) : null}
                  </>
                ) : entry.rateLimits.status === 'fetching' ? (
                  <span className="text-muted-foreground">
                    {t('t3Providers.refreshing', 'Refreshing…')}
                  </span>
                ) : (
                  <span className="rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-3xs font-medium text-destructive">
                    {getProviderUsageStatusLabel(entry.rateLimits, t)}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
