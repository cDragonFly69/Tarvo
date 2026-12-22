import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { getUsageProviderAccountsSectionId } from '@/components/status-bar/usage/usage-provider-settings-target'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { SidebarAccountPopoverCard, splitAccountDisplay } from './SidebarAccountPopoverCard'
import { SidebarAccountSummaryCard } from './SidebarAccountSummaryCard'
import { usePinQuotaSummary } from './sidebar-quota-pin-storage'
import { useSidebarAccountSwitcher } from './use-sidebar-account-switcher'
import {
  selectSidebarQuotaBars,
  type SidebarQuotaBar,
  type SidebarQuotaBarWindow
} from './sidebar-account-weekly-quota'

export type SidebarQuotaPopoverMode = 'closed' | 'summary' | 'switcher'

export const HOVER_OPEN_DELAY_MS = 180
export const HOVER_CLOSE_DELAY_MS = 220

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

export function SidebarAccountSwitcher(
  props: {
    pinnedSlot?: HTMLElement | null
  } = {}
): React.JSX.Element | null {
  if (typeof window === 'undefined' || !window.api?.preflight) {
    return null
  }
  return <SidebarAccountSwitcherInner pinnedSlot={props.pinnedSlot} />
}

function SidebarAccountSwitcherInner({
  pinnedSlot
}: {
  pinnedSlot?: HTMLElement | null
}): React.JSX.Element | null {
  const [popoverMode, setPopoverMode] = useState<SidebarQuotaPopoverMode>('closed')
  const [pinQuotaSummary, setPinQuotaSummary] = usePinQuotaSummary()
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const t = useTranslate()
  const locale = useIntlLocale()

  const clearHoverTimers = useCallback((): void => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  useEffect(() => clearHoverTimers, [clearHoverTimers])

  const handleHookOpenChange = useCallback((nextOpen: boolean): void => {
    if (!nextOpen) {
      setPopoverMode('closed')
    }
  }, [])

  const state = useSidebarAccountSwitcher(handleHookOpenChange)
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

  const profile = useAppStore((s) => s.tavroProfileAuthStatus)
  const providerName = getProviderDisplayName(activeProvider)
  const fullAccountLabel = currentAccount.label || providerName
  const { email } = splitAccountDisplay(fullAccountLabel)
  const googleAvatar = email
    ? accountsByProvider.antigravity?.find(
        (entry) => entry.avatarUrl && entry.label.trim().toLowerCase() === email.toLowerCase()
      )?.avatarUrl
    : undefined
  const matchingAvatar =
    profile?.state === 'connected' &&
    email &&
    profile.cloud?.email.trim().toLowerCase() === email.toLowerCase()
      ? profile.cloud.avatarUrl
      : undefined
  const avatarUrl = currentAccount.avatarUrl ?? matchingAvatar ?? googleAvatar

  const quotaBars = useMemo(
    () => selectSidebarQuotaBars(currentAccount.rateLimits),
    [currentAccount.rateLimits]
  )

  if (!hasAccounts) {
    return null
  }

  const totalAccounts = Math.max(
    1,
    providers.reduce((sum, item) => sum + (accountsByProvider[item.provider]?.length ?? 0), 0)
  )
  const remainingPercent = quotaBars.length
    ? Math.min(...quotaBars.map((bar) => bar.remainingPercent))
    : null
  const barLabels: Record<SidebarQuotaBarWindow, string> = {
    short: t('sidebar.quotaCard.short', '5h limit'),
    weekly: t('sidebar.quotaCard.weekly', 'Weekly limit'),
    monthly: t('sidebar.quotaCard.monthly', 'Monthly limit')
  }
  const otherProviderSummaries = providers
    .filter((item) => item.provider !== activeProvider)
    .map((item) => {
      const name = getProviderDisplayName(item.provider)
      const acct =
        accountsByProvider[item.provider]?.find((entry) => entry.isActive) ??
        accountsByProvider[item.provider]?.[0]
      const bars = selectSidebarQuotaBars(acct?.rateLimits ?? item)
      const pct = bars.length ? Math.min(...bars.map((bar) => bar.remainingPercent)) : null
      return pct !== null ? `${name}: ${pct}%` : name
    })
  const title = [
    fullAccountLabel === providerName ? providerName : `${providerName} · ${fullAccountLabel}`,
    ...quotaBars.map((bar) => {
      const reset = resetTitle(bar, now, locale, t)
      return `${barLabels[bar.window]}: ${bar.remainingPercent}%${reset ? ` · ${reset}` : ''}`
    }),
    ...otherProviderSummaries
  ].join('\n')

  const closePopover = (): void => {
    clearHoverTimers()
    setPopoverMode('closed')
    handleOpenChange(false)
  }

  const openSwitcher = (): void => {
    clearHoverTimers()
    setPopoverMode('switcher')
    handleOpenChange(true)
  }

  const handleRadixOpenChange = (nextOpen: boolean): void => {
    if (!nextOpen) {
      closePopover()
    }
  }

  const handlePillMouseEnter = (): void => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (pinQuotaSummary || popoverMode !== 'closed') {
      return
    }
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
    }
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null
      setPopoverMode((current) => (current === 'closed' ? 'summary' : current))
    }, HOVER_OPEN_DELAY_MS)
  }

  const scheduleSummaryClose = (): void => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (popoverMode !== 'summary') {
      return
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      setPopoverMode((current) => (current === 'summary' ? 'closed' : current))
    }, HOVER_CLOSE_DELAY_MS)
  }

  const handleContentMouseEnter = (): void => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  const handleContentMouseLeave = (): void => {
    scheduleSummaryClose()
  }

  const handlePillClick = (event: React.MouseEvent<HTMLButtonElement>): void => {
    // Prevent Radix PopoverTrigger from toggling a hovered summary popover closed on click.
    event.preventDefault()
    clearHoverTimers()
    if (popoverMode === 'switcher') {
      closePopover()
    } else {
      openSwitcher()
    }
  }

  const handleTogglePin = (): void => {
    clearHoverTimers()
    const nextPinned = !pinQuotaSummary
    setPinQuotaSummary(nextPinned)
    if (nextPinned && popoverMode === 'summary') {
      setPopoverMode('closed')
    }
  }

  const openProviderAccounts = (provider: ProviderRateLimits['provider']): void => {
    closePopover()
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

  const pinnedCard = pinQuotaSummary ? (
    <div
      data-sidebar-pinned-quota-card=""
      className="mb-1.5 animate-in fade-in-0 slide-in-from-bottom-1 duration-200 ease-out"
    >
      <SidebarAccountSummaryCard
        variant="pinned"
        activeProvider={activeProvider}
        currentAccount={currentAccount}
        providers={providers}
        accountsByProvider={accountsByProvider}
        avatarUrl={avatarUrl}
        totalAccounts={totalAccounts}
        now={now}
        isPinned={pinQuotaSummary}
        onTogglePin={handleTogglePin}
        onOpenSwitcher={openSwitcher}
      />
    </div>
  ) : null

  const renderedPinnedCard =
    pinnedCard === null
      ? null
      : pinnedSlot !== undefined
        ? pinnedSlot
          ? createPortal(pinnedCard, pinnedSlot)
          : null
        : pinnedCard

  const isPopoverOpen = popoverMode !== 'closed'

  return (
    <>
      {renderedPinnedCard}
      <Popover open={isPopoverOpen} onOpenChange={handleRadixOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-sidebar-account-switcher=""
            data-sidebar-quota-popover-mode={popoverMode}
            title={title}
            aria-label={title.replace(/\n/g, ', ')}
            aria-expanded={isPopoverOpen}
            onMouseEnter={handlePillMouseEnter}
            onMouseLeave={scheduleSummaryClose}
            onClick={handlePillClick}
            className={cn(
              'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-muted/55 px-2 text-worktree-sidebar-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition-colors duration-150 ease-out hover:border-border hover:bg-muted/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.06] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] dark:hover:bg-white/10',
              isPopoverOpen && 'border-border bg-muted/90 dark:bg-white/10'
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
            {providers.length > 1 && (
              <span
                data-sidebar-quota-provider-count=""
                className="text-[10px] font-medium leading-none text-muted-foreground tabular-nums"
              >
                +{providers.length - 1}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          tone="source-picker"
          data-sidebar-quota-popover=""
          data-sidebar-quota-popover-mode={popoverMode}
          onMouseEnter={handleContentMouseEnter}
          onMouseLeave={handleContentMouseLeave}
          onOpenAutoFocus={(event) => {
            if (popoverMode === 'summary') {
              event.preventDefault()
            }
          }}
          onEscapeKeyDown={() => {
            closePopover()
          }}
          className={cn(
            'max-w-[calc(100vw-1rem)] transition-[width,opacity] duration-200 ease-out',
            popoverMode === 'summary' ? 'w-[272px]' : 'w-[360px]'
          )}
        >
          {popoverMode === 'summary' ? (
            <SidebarAccountSummaryCard
              variant="popover"
              activeProvider={activeProvider}
              currentAccount={currentAccount}
              providers={providers}
              accountsByProvider={accountsByProvider}
              avatarUrl={avatarUrl}
              totalAccounts={totalAccounts}
              now={now}
              isPinned={pinQuotaSummary}
              onTogglePin={handleTogglePin}
              onOpenSwitcher={openSwitcher}
            />
          ) : (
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
          )}
        </PopoverContent>
      </Popover>
    </>
  )
}
