import React, { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import {
  ACCOUNT_LIST_GAP_PX,
  AccountAvatar,
  AccountQuotaBars,
  resolveAccountListMaxHeight,
  resolvePrimaryRemainingPercent,
  splitAccountDisplay
} from './SidebarAccountPopoverParts'
import {
  groupAccountsByWeeklyQuota,
  LOW_QUOTA_THRESHOLD_PERCENT,
  type SidebarAccountListEntry
} from './sidebar-account-weekly-quota'

export function SidebarAccountSwitchView(props: {
  providers: readonly ProviderRateLimits[]
  activeProvider: ProviderRateLimits['provider']
  providerAccounts: readonly ProviderQuotaAccountEntry[]
  now: number
  isRefreshing: boolean
  isSwitching: boolean
  onBack: () => void
  onSelectProvider: (provider: ProviderRateLimits['provider']) => void
  onRefresh: () => void
  onSwitchAccount: (provider: ProviderRateLimits['provider'], accountId: string) => void
  onAddAccount: (provider: ProviderRateLimits['provider']) => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const listRef = useRef<HTMLDivElement>(null)
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null)
  const scrollable = props.providerAccounts.length > 4
  const maxHeight = resolveAccountListMaxHeight(props.providerAccounts.length, measuredHeight)
  const addAccountLabel = t('sidebar.accountSwitcher.addAccount', 'Add {{provider}} Account', {
    provider: getProviderDisplayName(props.activeProvider)
  })
  const refreshLabel = t('common.refresh', 'Refresh')
  const { available, exhausted } = groupAccountsByWeeklyQuota(props.providerAccounts)

  useLayoutEffect(() => {
    if (!scrollable) {
      setMeasuredHeight(null)
      return
    }
    const list = listRef.current
    if (!list) {
      return
    }
    const visibleChildren: HTMLElement[] = []
    let cardCount = 0
    for (const child of Array.from(list.children) as HTMLElement[]) {
      visibleChildren.push(child)
      if (child.hasAttribute('data-sidebar-account-card')) {
        cardCount += 1
        if (cardCount >= 4) {
          break
        }
      }
    }
    const gap = Number.parseFloat(getComputedStyle(list).rowGap) || ACCOUNT_LIST_GAP_PX
    const visibleHeight = visibleChildren.reduce(
      (sum, child) => sum + child.getBoundingClientRect().height,
      0
    )
    setMeasuredHeight(
      visibleHeight > 0 ? visibleHeight + gap * Math.max(0, visibleChildren.length - 1) : null
    )
  }, [scrollable, props.providerAccounts, props.now])

  const renderAccountCard = ({
    account: entry,
    weekly
  }: SidebarAccountListEntry): React.JSX.Element => {
    const clickable = !entry.isActive && entry.canSwitch !== false && !props.isSwitching
    const fullLabel = entry.label || getProviderDisplayName(props.activeProvider)
    const { primary, email } = splitAccountDisplay(fullLabel)
    const secondaryLine = email ?? entry.planType ?? null
    const primaryRemainingPercent = resolvePrimaryRemainingPercent(entry.rateLimits)
    const isLowQuota =
      primaryRemainingPercent !== null &&
      primaryRemainingPercent > 0 &&
      primaryRemainingPercent <= LOW_QUOTA_THRESHOLD_PERCENT
    const isWeeklyExhausted = weekly.status === 'exhausted'
    const isWeeklyLow = weekly.status === 'low'
    return (
      <div
        key={entry.id}
        role={clickable ? 'button' : undefined}
        tabIndex={clickable ? 0 : undefined}
        data-sidebar-account-card={entry.id}
        data-weekly-quota-status={weekly.status}
        onClick={() => {
          if (clickable) {
            props.onSwitchAccount(props.activeProvider, entry.id)
          }
        }}
        onKeyDown={(event) => {
          if (clickable && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            props.onSwitchAccount(props.activeProvider, entry.id)
          }
        }}
        className={cn(
          'flex flex-col gap-2 rounded-xl border px-2.5 py-2 transition-[background-color,border-color,opacity]',
          entry.isActive
            ? 'border-foreground/[0.12] bg-foreground/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:border-white/[0.14] dark:bg-white/[0.06] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
            : clickable
              ? 'cursor-pointer border-transparent hover:border-border/80 hover:bg-accent/60'
              : 'border-transparent',
          isLowQuota && 'opacity-65 hover:opacity-100',
          isWeeklyExhausted &&
            'border-destructive/30 bg-destructive/[0.03] opacity-80 hover:border-destructive/50 hover:opacity-100',
          isWeeklyExhausted && clickable && 'cursor-pointer'
        )}
      >
        <div className="flex items-start gap-2.5">
          <span className={cn('shrink-0', isWeeklyExhausted && 'opacity-85 grayscale-[45%]')}>
            <AccountAvatar entry={entry} size="md" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="truncate text-[13px] font-semibold leading-tight text-foreground"
                title={primary || getProviderDisplayName(props.activeProvider)}
              >
                {primary || getProviderDisplayName(props.activeProvider)}
              </span>
              {isWeeklyExhausted ? (
                <span
                  data-weekly-exhausted-badge=""
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-3xs leading-none font-semibold whitespace-nowrap text-destructive"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-current" />
                  {t('sidebar.accountSwitcher.weeklyExhausted', 'Weekly exhausted')}
                </span>
              ) : isWeeklyLow ? (
                <span
                  data-weekly-low-badge=""
                  className="inline-flex shrink-0 items-center rounded-full border border-transparent bg-status-warning-background px-1.5 py-0.5 text-3xs leading-none font-semibold whitespace-nowrap text-status-warning-text"
                >
                  {t('sidebar.accountSwitcher.lowQuotaBadge', 'Low quota')}
                </span>
              ) : null}
            </div>
            {secondaryLine ? (
              <div className="mt-0.5 break-all text-[11px] leading-snug text-muted-foreground">
                {secondaryLine}
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
            {isLowQuota ? (
              <span
                data-low-quota-badge=""
                className="text-[11px] font-medium tabular-nums text-destructive"
              >
                {t(
                  'sidebar.accountSwitcher.lowQuotaRemaining',
                  locale.startsWith('zh') ? '剩余 {{percent}}%' : '{{percent}}% left',
                  { percent: primaryRemainingPercent }
                )}
              </span>
            ) : null}
            {entry.isActive ? (
              <Check
                className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                strokeWidth={2.25}
                aria-hidden
              />
            ) : null}
          </div>
        </div>
        <AccountQuotaBars rateLimits={entry.rateLimits} now={props.now} className="pl-[42px]" />
      </div>
    )
  }

  return (
    <div data-sidebar-account-switch-view="">
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('sidebar.accountSwitcher.back', '返回')}
            data-account-switch-back=""
            onClick={props.onBack}
          >
            <ChevronLeft className="size-3.5" aria-hidden />
          </Button>
          <span className="truncate text-[14px] font-semibold text-foreground">
            {t('sidebar.accountSwitcher.title', 'Switch Account')}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={addAccountLabel}
                onClick={() => props.onAddAccount(props.activeProvider)}
              >
                <Plus className="size-3.5" aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {addAccountLabel}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={refreshLabel}
                disabled={props.isRefreshing}
                onClick={props.onRefresh}
              >
                <RefreshCw
                  className={cn('size-3.5', props.isRefreshing && 'animate-spin')}
                  aria-hidden
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {refreshLabel}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {props.providers.length > 1 ? (
        <div className="mb-2.5 flex items-center gap-1 rounded-lg bg-muted/70 p-0.5">
          {props.providers.map((provider) => {
            const active = provider.provider === props.activeProvider
            return (
              <button
                key={provider.provider}
                type="button"
                onClick={() => props.onSelectProvider(provider.provider)}
                className={cn(
                  'flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {getProviderDisplayName(provider.provider)}
              </button>
            )
          })}
        </div>
      ) : null}

      {props.providerAccounts.length === 0 ? (
        <div
          data-sidebar-account-empty=""
          className="rounded-lg border border-dashed border-border/70 px-3 py-4 text-center text-[11px] text-muted-foreground"
        >
          {t('sidebar.accountSwitcher.empty', '暂无可用账号，请在设置中添加或登录账号。')}
        </div>
      ) : null}
      <div
        ref={listRef}
        data-sidebar-account-list=""
        data-account-list-count={props.providerAccounts.length}
        data-account-list-scrollable={scrollable ? 'true' : 'false'}
        className={cn(
          'flex flex-col gap-1.5',
          scrollable && 'overflow-y-auto scrollbar-sleek pr-0.5'
        )}
        style={{ maxHeight: maxHeight ?? undefined }}
      >
        {available.map(renderAccountCard)}
        {exhausted.length > 0 ? (
          <>
            <div
              data-weekly-exhausted-divider=""
              data-weekly-exhausted-count={exhausted.length}
              className="flex items-center gap-2 px-0.5 pt-1 text-[11px] leading-4 font-semibold text-destructive"
            >
              <span aria-hidden className="h-px flex-1 bg-destructive/25" />
              <span>
                {t(
                  'sidebar.accountSwitcher.weeklyExhaustedGroup',
                  'Weekly quota exhausted ({{count}})',
                  { count: exhausted.length }
                )}
              </span>
              <span aria-hidden className="h-px flex-1 bg-destructive/25" />
            </div>
            {exhausted.map(renderAccountCard)}
          </>
        ) : null}
      </div>
    </div>
  )
}
