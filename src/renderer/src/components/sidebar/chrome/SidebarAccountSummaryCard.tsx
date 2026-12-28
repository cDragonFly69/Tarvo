import React, { useMemo } from 'react'
import { ChevronRight, Pin, PinOff } from 'lucide-react'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { buildFlatQuotaMetrics } from '@/components/status-bar/usage/provider-quota-flat-metrics'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'
import { formatPlanLabel } from '@/components/status-bar/usage/usage-roster-formatting'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { splitAccountDisplay } from './SidebarAccountPopoverParts'
import { SidebarQuotaRingWindowBadge } from './SidebarQuotaMicroRing'
import {
  classifyRemainingQuota,
  selectSidebarQuotaBars,
  selectSidebarQuotaRingBar,
  type SidebarQuotaBarWindow,
  type WeeklyQuotaStatus
} from './sidebar-account-weekly-quota'

const CRITICAL_REMAINING = 2
const WARNING_REMAINING = 10

const clockOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
}
const datedOptions: Intl.DateTimeFormatOptions = { ...clockOptions, month: 'short', day: 'numeric' }

type SummaryBarItem = {
  key: string
  label: string
  rawLabel?: string
  remainingPercent: number | null
  resetsAt: number | null
  isShortWindow: boolean
  status: WeeklyQuotaStatus
}

function formatResetCaption(
  at: number | null,
  isShortWindow: boolean,
  now: number,
  locale: string,
  t: Translate
): { label: string; countdown: string } | null {
  if (at == null || at <= now) {
    return null
  }
  const countdown = formatResetsInCaption(at, now, locale, t)
  if (!countdown) {
    return null
  }
  const today = isShortWindow && new Date(at).toDateString() === new Date(now).toDateString()
  const time = uiDateTimeFormat(today ? clockOptions : datedOptions, locale).format(at)
  const label = today
    ? t('sidebar.quotaCard.today', 'Resets at {{time}}', { time })
    : t('sidebar.quotaCard.dated', 'Resets {{time}}', { time })
  return { label, countdown }
}

function summaryFillClass(percent: number | null): string {
  if (percent === null) {
    return 'bg-muted-foreground/40'
  }
  if (percent <= CRITICAL_REMAINING) {
    return 'bg-destructive/65'
  }
  if (percent <= WARNING_REMAINING) {
    return 'bg-status-warning'
  }
  return 'bg-muted-foreground dark:bg-foreground/80'
}

function summaryTrackClass(status: WeeklyQuotaStatus): string {
  return status === 'exhausted'
    ? 'bg-destructive/15 dark:bg-destructive/20'
    : 'bg-foreground/10 dark:bg-white/10'
}

function summaryPercentClass(percent: number | null): string {
  if (percent === null) {
    return 'text-muted-foreground'
  }
  if (percent <= CRITICAL_REMAINING) {
    return 'font-semibold text-destructive'
  }
  if (percent <= WARNING_REMAINING) {
    return 'font-medium text-status-warning-text'
  }
  return 'text-worktree-sidebar-foreground/75'
}

function buildSummaryBars(limits: ProviderRateLimits, t: Translate): readonly SummaryBarItem[] {
  if (limits.buckets && limits.buckets.length > 0) {
    return buildFlatQuotaMetrics(limits, t, 4).map((metric) => {
      const pct =
        metric.remainingPercent === null
          ? null
          : Math.max(0, Math.min(100, Math.round(metric.remainingPercent)))
      return {
        key: metric.key,
        label: metric.label,
        rawLabel: metric.rawLabel,
        remainingPercent: pct,
        resetsAt: metric.resetsAt ?? null,
        isShortWindow: metric.windowMinutes > 0 && metric.windowMinutes <= 1440,
        status: classifyRemainingQuota(pct)
      }
    })
  }
  const barLabels: Record<SidebarQuotaBarWindow, string> = {
    short: t('sidebar.quotaCard.short', '5h limit'),
    weekly: t('sidebar.quotaCard.weekly', 'Weekly limit'),
    monthly: t('sidebar.quotaCard.monthly', 'Monthly limit')
  }
  return selectSidebarQuotaBars(limits).map((bar) => ({
    key: bar.window,
    label: barLabels[bar.window],
    remainingPercent: bar.remainingPercent,
    resetsAt: bar.resetsAt ?? null,
    isShortWindow: bar.window === 'short',
    status: bar.status
  }))
}

type ProviderSummarySection = {
  provider: ProviderRateLimits['provider']
  providerName: string
  accountName: string
  plan: string | null
  avatarUrl: string | null | undefined
  isActive: boolean
  ringWindow: SidebarQuotaBarWindow | null
  bars: readonly SummaryBarItem[]
}

type SidebarAccountSummaryCardProps = {
  variant: 'popover' | 'pinned'
  focusedProvider?: ProviderRateLimits['provider']
  activeProvider: ProviderRateLimits['provider']
  activeProviders?: ReadonlySet<ProviderRateLimits['provider']>
  currentAccount: ProviderQuotaAccountEntry
  providers: readonly ProviderRateLimits[]
  accountsByProvider?: Partial<
    Record<ProviderRateLimits['provider'], readonly ProviderQuotaAccountEntry[]>
  >
  avatarUrl?: string | null
  totalAccounts: number
  now: number
  isPinned: boolean
  onTogglePin: () => void
  onOpenSwitcher: () => void
}

export function SidebarAccountSummaryCard({
  variant,
  focusedProvider,
  activeProvider,
  activeProviders,
  currentAccount,
  providers,
  accountsByProvider,
  avatarUrl,
  totalAccounts,
  now,
  isPinned,
  onTogglePin,
  onOpenSwitcher
}: SidebarAccountSummaryCardProps): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const pinLabel = isPinned
    ? t('sidebar.quotaCard.unpin', 'Unpin')
    : t('sidebar.quotaCard.pin', 'Pin to bottom-left')
  const switchLabel = t('sidebar.accountSwitcher.title', 'Switch Account')

  const providerSummaries = useMemo<readonly ProviderSummarySection[]>(() => {
    return providers.map((item) => {
      const provider = item.provider
      const providerName = getProviderDisplayName(provider)
      const list = accountsByProvider?.[provider]
      const account =
        provider === activeProvider
          ? currentAccount
          : (list?.find((entry) => entry.isActive) ??
            list?.[0] ?? {
              id: provider,
              label: providerName,
              isActive: true,
              rateLimits: item
            })
      const fullAccountLabel = account.label || providerName
      const { email } = splitAccountDisplay(fullAccountLabel)
      const accountName = email ?? (fullAccountLabel === providerName ? '' : fullAccountLabel)
      const plan = formatPlanLabel(account.planType || account.rateLimits.planType, provider)
      const isActive = activeProviders?.has(provider) ?? false
      const ringBar = selectSidebarQuotaRingBar(
        selectSidebarQuotaBars(account.rateLimits),
        isActive
      )
      return {
        provider,
        providerName,
        accountName,
        plan: plan || null,
        avatarUrl:
          provider === activeProvider ? (avatarUrl ?? account.avatarUrl) : account.avatarUrl,
        isActive,
        ringWindow: ringBar?.window ?? null,
        bars: buildSummaryBars(account.rateLimits, t)
      }
    })
  }, [providers, activeProvider, activeProviders, currentAccount, accountsByProvider, avatarUrl, t])

  const isMulti = providerSummaries.length > 1

  return (
    <div
      data-sidebar-quota-summary-card=""
      data-sidebar-quota-summary-variant={variant}
      onClick={onOpenSwitcher}
      className={cn(
        'group flex w-full cursor-pointer flex-col gap-2 text-left transition-colors duration-150 ease-out',
        variant === 'pinned'
          ? 'rounded-xl border border-border/60 bg-worktree-sidebar-accent/45 px-2.5 py-2 hover:border-border/90 hover:bg-worktree-sidebar-accent/70 dark:bg-white/[0.04] dark:hover:bg-white/[0.07]'
          : 'p-3'
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-col',
          isMulti ? 'max-h-[min(55vh,380px)] gap-2 overflow-y-auto scrollbar-sleek' : 'gap-2'
        )}
      >
        {providerSummaries.map((section, index) => (
          <div
            key={section.provider}
            data-sidebar-quota-provider={section.provider}
            data-focused={section.provider === focusedProvider || undefined}
            className={cn(
              'flex min-w-0 flex-col data-focused:rounded-lg data-focused:bg-primary/5 data-focused:ring-1 data-focused:ring-inset data-focused:ring-primary/10 data-focused:p-1.5',
              isMulti ? 'gap-1.5' : 'gap-2',
              index > 0 && 'border-t border-border/50 pt-2'
            )}
          >
            <div className="flex w-full min-w-0 flex-col gap-1 text-xs leading-4 text-worktree-sidebar-foreground">
              <div className="flex w-full min-w-0 items-center gap-1.5">
                <ProviderIcon
                  provider={section.provider}
                  size={section.provider === 'codex' ? 16 : 15}
                  className="shrink-0"
                />
                <span className="min-w-0 truncate font-semibold">{section.providerName}</span>
                {section.plan && (
                  <span className="min-w-0 truncate text-worktree-sidebar-foreground/65">
                    · {section.plan}
                  </span>
                )}
                {index === 0 && (
                  <div className="ml-auto flex shrink-0 items-center gap-0.5">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          data-sidebar-quota-pin-button=""
                          aria-label={pinLabel}
                          aria-pressed={isPinned}
                          title={pinLabel}
                          onClick={(event) => {
                            event.stopPropagation()
                            onTogglePin()
                          }}
                          className={cn(
                            'grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            isPinned && 'bg-accent/80 text-foreground'
                          )}
                        >
                          {isPinned ? (
                            <PinOff className="size-3.5" aria-hidden />
                          ) : (
                            <Pin className="size-3.5" aria-hidden />
                          )}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={4}>
                        {pinLabel}
                      </TooltipContent>
                    </Tooltip>
                    <ChevronRight
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5"
                    />
                  </div>
                )}
              </div>
              {section.ringWindow && (
                <div className="flex flex-wrap items-center gap-1">
                  <SidebarQuotaRingWindowBadge
                    ringWindow={section.ringWindow}
                    isActive={section.isActive}
                    t={t}
                  />
                </div>
              )}
            </div>

            {section.accountName && (
              <div className="flex w-full min-w-0 items-center gap-1.5 text-xs">
                <TavroProfileAvatar
                  name={section.accountName}
                  avatarUrl={section.avatarUrl}
                  className="size-[16px] text-3xs"
                />
                <span
                  data-sidebar-account-name=""
                  className="min-w-0 truncate text-worktree-sidebar-foreground/70"
                  title={section.accountName}
                >
                  {section.accountName}
                </span>
              </div>
            )}

            {section.bars.length > 0 && (
              <div data-sidebar-quota-bars="" className="flex min-w-0 flex-col gap-1.5">
                {section.bars.map((bar) => {
                  const reset = formatResetCaption(bar.resetsAt, bar.isShortWindow, now, locale, t)
                  const width =
                    bar.status === 'exhausted' || bar.remainingPercent === null
                      ? 0
                      : bar.remainingPercent
                  return (
                    <div
                      key={bar.key}
                      data-sidebar-quota-bar={bar.key}
                      data-sidebar-quota-tone={bar.status}
                      className="flex min-w-0 flex-col gap-1 text-xs leading-4"
                    >
                      <div className="flex items-center gap-1.5 tabular-nums">
                        <span
                          data-sidebar-quota-label=""
                          className="min-w-0 truncate text-worktree-sidebar-foreground/85"
                          title={bar.rawLabel ?? bar.label}
                        >
                          {bar.label}
                        </span>
                        {reset && (
                          <span
                            data-sidebar-quota-reset=""
                            className="min-w-0 truncate text-[11px] text-worktree-sidebar-foreground/60"
                            title={reset.countdown}
                          >
                            {reset.label}
                          </span>
                        )}
                        <span
                          data-sidebar-quota-percent=""
                          className={cn(
                            'ml-auto shrink-0',
                            summaryPercentClass(bar.remainingPercent)
                          )}
                        >
                          {bar.remainingPercent !== null ? `${bar.remainingPercent}%` : '—'}
                        </span>
                      </div>
                      <div
                        data-sidebar-quota-track=""
                        className={cn(
                          'h-1 w-full overflow-hidden rounded-full',
                          summaryTrackClass(bar.status)
                        )}
                      >
                        <div
                          data-sidebar-quota-fill=""
                          className={cn(
                            'h-full rounded-full transition-[width] duration-300 ease-out',
                            summaryFillClass(bar.remainingPercent)
                          )}
                          style={{ width: `${width}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-border/55 pt-1.5">
        <button
          type="button"
          data-sidebar-quota-summary-switch=""
          onClick={(event) => {
            event.stopPropagation()
            onOpenSwitcher()
          }}
          className="flex w-full items-center justify-between rounded-md px-1 py-0.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>
            {switchLabel} ({totalAccounts})
          </span>
          <ChevronRight aria-hidden className="size-3.5 shrink-0" />
        </button>
      </div>
    </div>
  )
}
