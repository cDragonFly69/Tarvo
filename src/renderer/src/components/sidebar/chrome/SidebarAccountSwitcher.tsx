import React, { useMemo, useState } from 'react'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { getUsageProviderAccountsSectionId } from '@/components/status-bar/usage/usage-provider-settings-target'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { SidebarAccountPopoverCard } from './SidebarAccountPopoverCard'
import { useSidebarAccountSwitcher } from './use-sidebar-account-switcher'
import {
  selectSidebarQuotaBars,
  type SidebarQuotaBar,
  type SidebarQuotaBarWindow
} from './sidebar-account-weekly-quota'

const CRITICAL_PERCENT = 15
const LOW_PERCENT = 35

function ringColor(percent: number): string {
  if (percent < CRITICAL_PERCENT) {
    return '#EF4444'
  }
  if (percent <= LOW_PERCENT) {
    return '#F59E0B'
  }
  return '#10B981'
}

const clockOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
}
const datedOptions: Intl.DateTimeFormatOptions = { ...clockOptions, month: 'short', day: 'numeric' }

function resetTitle(
  bar: SidebarQuotaBar,
  now: number,
  locale: string,
  t: Translate
): string | null {
  const at = bar.resetsAt
  if (at == null || at <= now) {
    return null
  }
  const today =
    bar.window === 'short' && new Date(at).toDateString() === new Date(now).toDateString()
  const time = uiDateTimeFormat(today ? clockOptions : datedOptions, locale).format(at)
  return today
    ? t('sidebar.quotaCard.today', 'Resets at {{time}}', { time })
    : t('sidebar.quotaCard.dated', 'Resets {{time}}', { time })
}

function QuotaMicroRing({ percent }: { percent: number }): React.JSX.Element {
  return (
    <svg
      data-sidebar-quota-ring=""
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden
      className="shrink-0 -rotate-90"
      fill="none"
      strokeWidth={2}
    >
      <circle cx="8" cy="8" r="7" className="stroke-[#E2E8F0] dark:stroke-white/[0.14]" />
      <circle
        cx="8"
        cy="8"
        r="7"
        pathLength={100}
        stroke={ringColor(percent)}
        strokeLinecap="round"
        strokeDasharray={100}
        strokeDashoffset={100 - percent}
        className="transition-[stroke,stroke-dashoffset] duration-500 ease-out"
      />
    </svg>
  )
}

export function SidebarAccountSwitcher(): React.JSX.Element | null {
  if (typeof window === 'undefined' || !window.api?.preflight) {
    return null
  }
  return <SidebarAccountSwitcherInner />
}

function SidebarAccountSwitcherInner(): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const t = useTranslate()
  const locale = useIntlLocale()
  const state = useSidebarAccountSwitcher(setOpen)
  const {
    now,
    controller,
    hasAccounts,
    providers,
    activeProvider,
    accountsByProvider,
    currentAccount,
    isRefreshing,
    isSwitching,
    handleOpenChange,
    handleSwitchAccount,
    handleRefresh
  } = state
  const providerName = getProviderDisplayName(activeProvider)
  const fullAccountLabel = currentAccount.label || providerName
  const quotaBars = useMemo(
    () => selectSidebarQuotaBars(currentAccount.rateLimits),
    [currentAccount.rateLimits]
  )
  if (!hasAccounts) {
    return null
  }
  const remainingPercent = quotaBars.length
    ? Math.min(...quotaBars.map((bar) => bar.remainingPercent))
    : null
  const barLabels: Record<SidebarQuotaBarWindow, string> = {
    short: t('sidebar.quotaCard.short', '5h limit'),
    weekly: t('sidebar.quotaCard.weekly', 'Weekly limit'),
    monthly: t('sidebar.quotaCard.monthly', 'Monthly limit')
  }
  const title = [
    fullAccountLabel === providerName ? providerName : `${providerName} · ${fullAccountLabel}`,
    ...quotaBars.map((bar) => {
      const reset = resetTitle(bar, now, locale, t)
      return `${barLabels[bar.window]}: ${bar.remainingPercent}%${reset ? ` · ${reset}` : ''}`
    })
  ].join('\n')
  const openProviderAccounts = (provider: ProviderRateLimits['provider']): void => {
    setOpen(false)
    if (controller) {
      controller.handleOpenProviderAccounts(
        getUsageProviderAccountsSectionId(provider) ? provider : null
      )
      return
    }
    const store = useAppStore.getState()
    store.openSettingsPage()
    store.openSettingsTarget({ pane: 'accounts', repoId: null })
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-sidebar-account-switcher=""
          title={title}
          aria-label={title.replace(/\n/g, ', ')}
          className={cn(
            'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-muted/55 px-2 text-worktree-sidebar-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition-colors duration-150 ease-out hover:border-border hover:bg-muted/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.06] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] dark:hover:bg-white/10',
            open && 'border-border bg-muted/90 dark:bg-white/10'
          )}
        >
          <ProviderIcon provider={activeProvider} size={13} />
          {remainingPercent !== null && (
            <>
              <QuotaMicroRing percent={remainingPercent} />
              <span className="text-[11.5px] font-medium leading-none tabular-nums">
                {remainingPercent}%
              </span>
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={10}
        tone="source-picker"
        className="w-[360px] max-w-[calc(100vw-1rem)]"
      >
        <SidebarAccountPopoverCard
          providers={providers}
          activeProvider={activeProvider}
          accountsByProvider={accountsByProvider}
          now={now}
          isRefreshing={isRefreshing}
          isSwitching={isSwitching}
          onRefresh={handleRefresh}
          onSwitchAccount={handleSwitchAccount}
          onAddAccount={openProviderAccounts}
        />
      </PopoverContent>
    </Popover>
  )
}
