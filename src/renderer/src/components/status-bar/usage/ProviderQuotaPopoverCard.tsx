import React, { useState } from 'react'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { recomputeOn } from '@/lib/recompute-on'
import {
  getProviderDisplayName,
  getUsageWindowSections,
  hasUsageData
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { getProviderUsageStatusLabel } from '../../../../../shared/agent-usage/status-copy/usage-error-copy'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'
import {
  buildAccountGroupSummaries,
  formatAccountIdentity,
  selectRecommendedSwitchAccountId
} from './provider-quota-card-groups'
import { ProviderQuotaMetricsGrid } from './ProviderQuotaMetricsGrid'
import { formatTimeAgo, ProviderIcon } from './provider-usage-panel'
import type { UsageHealthTone } from './usage-health-tone'
import { formatPlanLabel } from './usage-roster-formatting'
import { useResetCountdownClock } from './useResetCountdownClock'
import { formatResetsInCaption } from './usage-reset-caption'

const SUMMARY_TONE_CLASS: Record<UsageHealthTone, string> = {
  healthy: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  urgent: 'text-red-600 dark:text-red-400'
}

function planBadgeClass(label: string): string {
  const lower = label.toLowerCase()
  if (lower.includes('ultra') || lower.includes('max')) {
    return 'border-purple-500/30 bg-purple-500/12 text-purple-700 dark:text-purple-300'
  }
  if (lower.includes('pro') || lower.includes('plus') || lower.includes('team')) {
    return 'border-sky-500/30 bg-sky-500/12 text-sky-700 dark:text-sky-300'
  }
  return 'border-border/80 bg-secondary/80 text-muted-foreground'
}

function PlanBadge({ label }: { label: string }): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[9.5px] font-semibold leading-tight tracking-[0.01em]',
        planBadgeClass(label)
      )}
    >
      {label}
    </span>
  )
}

function compactResetText(caption: string | null): string | null {
  if (!caption) {
    return null
  }
  return caption
    .replace(/后重置$/, '')
    .replace(/^Resets in\s+/i, '')
    .replace(/\s+/g, '')
}

function groupDotClass(label: string): string {
  const lower = label.toLowerCase()
  if (lower.includes('gemini')) {
    return 'bg-sky-500 dark:bg-sky-400'
  }
  if (lower.includes('claude') || lower.includes('gpt')) {
    return 'bg-amber-500 dark:bg-amber-400'
  }
  return 'bg-muted-foreground/60'
}

function InactiveAccountRow({
  account,
  providerId,
  recommended,
  expanded,
  now,
  onToggle,
  onSwitch
}: {
  account: ProviderQuotaAccountEntry
  providerId: ProviderRateLimits['provider']
  recommended: boolean
  expanded: boolean
  now: number
  onToggle: () => void
  onSwitch?: (provider: ProviderRateLimits['provider'], accountId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const identity = formatAccountIdentity(account, account.id)
  const plan = formatPlanLabel(account.planType ?? account.rateLimits.planType, providerId)
  const summaries = hasUsageData(account.rateLimits)
    ? buildAccountGroupSummaries(account.rateLimits, t)
    : []

  return (
    <div
      className={cn(
        'transition-colors',
        recommended && 'border-l-2 border-l-emerald-500 bg-emerald-500/[0.04]'
      )}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onToggle()
          }
        }}
        className={cn(
          'cursor-pointer space-y-1.5 py-2.5 pr-3.5 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          recommended ? 'pl-3' : 'pl-3.5'
        )}
      >
        <div className="flex items-center gap-2">
          <TavroProfileAvatar
            name={identity.label}
            avatarUrl={account.avatarUrl}
            className={cn('size-6 shrink-0 text-[11px] font-semibold', identity.avatarClass)}
          />
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              title={identity.label}
              className="truncate text-[12px] font-medium text-foreground"
            >
              {identity.label}
            </span>
            {plan ? <PlanBadge label={plan} /> : null}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {account.canSwitch && onSwitch ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onSwitch(providerId, account.id)
                }}
                className={cn(
                  'cursor-pointer rounded-md px-2 py-0.5 text-3xs font-medium transition-colors',
                  recommended
                    ? 'bg-foreground text-background hover:opacity-90'
                    : 'border border-border/80 bg-background text-foreground/85 hover:bg-accent'
                )}
              >
                {recommended
                  ? t('modelRoute.recommendedSwitchShort', '推荐')
                  : t('modelRoute.switchAccount', '切换')}
              </button>
            ) : null}
            {expanded ? (
              <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
            ) : (
              <ChevronRight aria-hidden className="size-3.5 text-muted-foreground/70" />
            )}
          </div>
        </div>

        {!expanded ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-8 text-3xs leading-tight tabular-nums">
            {summaries.length > 0 ? (
              summaries.map((item) => {
                const reset =
                  item.remainingPercent < 100
                    ? compactResetText(formatResetsInCaption(item.resetsAt, now, intlLocale, t))
                    : null
                return (
                  <span
                    key={item.id}
                    title={item.fullLabel}
                    className="inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span
                      aria-hidden
                      className={cn('size-1.5 rounded-full', groupDotClass(item.shortLabel))}
                    />
                    <span className="text-muted-foreground">{item.shortLabel}</span>
                    <span className={cn('font-semibold', SUMMARY_TONE_CLASS[item.tone])}>
                      {item.remainingPercent}%
                    </span>
                    {reset ? <span className="text-muted-foreground/80">· {reset}</span> : null}
                  </span>
                )
              })
            ) : account.rateLimits.status === 'fetching' ? (
              <span className="text-3xs text-muted-foreground">
                {t('t3Providers.refreshing', '正在刷新…')}
              </span>
            ) : (
              <span className="text-3xs text-muted-foreground">
                {getProviderUsageStatusLabel(account.rateLimits, t)}
              </span>
            )}
          </div>
        ) : null}
      </div>

      {expanded ? (
        <div className="border-t border-border/50 bg-muted/20 px-3.5 py-2.5">
          <ProviderQuotaMetricsGrid limits={account.rateLimits} now={now} />
        </div>
      ) : null}
    </div>
  )
}

export function ProviderQuotaPopoverCard({
  provider,
  accounts,
  isRefreshing,
  onRefresh,
  onManageProvider,
  onSwitchAccount
}: {
  provider: ProviderRateLimits
  accounts: readonly ProviderQuotaAccountEntry[]
  isRefreshing: boolean
  onRefresh?: () => void
  onManageProvider?: (provider: ProviderRateLimits['provider']) => void
  onSwitchAccount?: (provider: ProviderRateLimits['provider'], accountId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set())

  const resetTimes = accounts.flatMap((account) =>
    getUsageWindowSections(account.rateLimits).map((section) => section.window?.resetsAt)
  )
  const now = useResetCountdownClock(resetTimes)

  const name = getProviderDisplayName(provider.provider)
  const activeAccount = accounts.find((account) => account.isActive) ?? accounts[0]
  const otherAccounts = accounts.filter((account) => account !== activeAccount)
  const hasMultipleAccounts = accounts.length > 1
  const recommendedId = selectRecommendedSwitchAccountId(accounts)

  const latestUpdatedAt = Math.max(
    provider.updatedAt,
    ...accounts.map((account) => account.rateLimits.updatedAt)
  )
  const updatedLabel =
    isRefreshing || (activeAccount?.rateLimits.status === 'fetching' && !latestUpdatedAt)
      ? t('t3Providers.refreshing', '正在刷新…')
      : latestUpdatedAt > 0
        ? t('auto.components.status.bar.tooltip.updatedAgo', 'Updated {{time}}', {
            time: recomputeOn([now], () => formatTimeAgo(latestUpdatedAt, t))
          })
        : t('auto.components.status.bar.tooltip.notYetUpdated', 'Not yet updated')

  const activeIdentity = activeAccount ? formatAccountIdentity(activeAccount, name) : null
  const activePlan = activeAccount
    ? formatPlanLabel(
        activeAccount.planType ?? activeAccount.rateLimits.planType,
        provider.provider
      )
    : null

  const toggleExpanded = (accountId: string): void => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(accountId)) {
        next.delete(accountId)
      } else {
        next.add(accountId)
      }
      return next
    })
  }

  return (
    <div className="w-full text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border/70 bg-secondary/70">
            <ProviderIcon provider={provider.provider} size={13} />
          </span>
          <span className="truncate text-[13px] font-semibold tracking-tight text-foreground">
            {name}
          </span>
          {hasMultipleAccounts ? (
            <span className="inline-flex shrink-0 items-center rounded-full bg-muted/70 px-1.5 py-px text-3xs font-medium tabular-nums text-muted-foreground">
              {accounts.length}
            </span>
          ) : null}
        </div>
        {onRefresh ? (
          <button
            type="button"
            disabled={isRefreshing}
            onClick={onRefresh}
            aria-label={t('auto.components.status.bar.StatusBar.c8857b40f7', 'Refresh usage data')}
            title={t('auto.components.status.bar.StatusBar.c8857b40f7', 'Refresh usage data')}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw aria-hidden className={cn('size-3.5', isRefreshing && 'animate-spin')} />
          </button>
        ) : null}
      </div>

      {activeAccount && activeIdentity ? (
        <div className="space-y-3 px-3.5 py-3">
          {hasMultipleAccounts || activeAccount.label.trim().length > 0 ? (
            <div className="flex items-center gap-2">
              <TavroProfileAvatar
                name={activeIdentity.label}
                avatarUrl={activeAccount.avatarUrl}
                className={cn(
                  'size-6 shrink-0 text-[11px] font-semibold',
                  activeIdentity.avatarClass,
                  hasMultipleAccounts &&
                    'ring-1 ring-emerald-500/70 ring-offset-1 ring-offset-popover'
                )}
              />
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  title={activeIdentity.label}
                  className="truncate text-[12px] font-semibold tracking-tight text-foreground"
                >
                  {activeIdentity.label}
                </span>
                {activePlan ? <PlanBadge label={activePlan} /> : null}
              </div>
              {hasMultipleAccounts ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-3xs font-medium text-emerald-600 dark:text-emerald-400">
                  <span aria-hidden className="size-1.5 rounded-full bg-emerald-500" />
                  {t('modelRoute.activeAccountBadgeShort', '当前')}
                </span>
              ) : null}
            </div>
          ) : null}
          <ProviderQuotaMetricsGrid limits={activeAccount.rateLimits} now={now} />
        </div>
      ) : null}

      {otherAccounts.length > 0 ? (
        <div>
          <div className="flex items-center justify-between border-y border-border/60 bg-muted/25 px-3.5 py-1.5 text-3xs text-muted-foreground">
            <span className="font-medium">
              {t('modelRoute.otherAccountsHint', '其他账号（点击展开详情）')}
            </span>
            <span className="tabular-nums">{otherAccounts.length}</span>
          </div>
          <div className="divide-y divide-border/60">
            {otherAccounts.map((account) => (
              <InactiveAccountRow
                key={account.id}
                account={account}
                providerId={provider.provider}
                recommended={account.id === recommendedId}
                expanded={expandedIds.has(account.id)}
                now={now}
                onToggle={() => toggleExpanded(account.id)}
                onSwitch={onSwitchAccount}
              />
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between border-t border-border/70 bg-muted/20 px-3.5 py-2 text-2xs text-muted-foreground">
        <span className="truncate">{updatedLabel}</span>
        {onManageProvider ? (
          <button
            type="button"
            onClick={() => onManageProvider(provider.provider)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {t('modelRoute.manageProviders', '管理提供商')}
            <ChevronRight aria-hidden className="size-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  )
}
