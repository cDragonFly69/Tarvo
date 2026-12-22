import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { Popover, PopoverContent, PopoverAnchor } from '@/components/ui/popover'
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

const CRITICAL_PERCENT = 20
const LOW_PERCENT = 50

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

type Provider = ProviderRateLimits['provider']

function providerFirst(providers: readonly ProviderRateLimits[], first: Provider) {
  return providers.toSorted((a, b) => Number(b.provider === first) - Number(a.provider === first))
}

function QuotaMicroRing({ percent }: { percent: number }): React.JSX.Element {
  return (
    <svg
      data-sidebar-quota-ring=""
      viewBox="0 0 22 22"
      width="22"
      height="22"
      aria-hidden
      className="absolute -rotate-90"
      fill="none"
      strokeWidth={1.75}
    >
      <circle cx="11" cy="11" r="9.8" className="stroke-slate-200 dark:stroke-white/[0.14]" />
      <circle
        cx="11"
        cy="11"
        r="9.8"
        pathLength={100}
        stroke="currentColor"
        strokeLinecap="round"
        strokeDasharray={100}
        strokeDashoffset={100 - percent}
        className="transition-[stroke-width,stroke-dashoffset] duration-200 ease-out group-hover/ring:[stroke-width:2.2px]"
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
  const [focusedProvider, setFocusedProvider] = useState<Provider>()
  const anchorRef = useRef<HTMLDivElement>(null)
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

  const activeFirst = useMemo(
    () => providerFirst(providers, activeProvider),
    [providers, activeProvider]
  )
  const rings = useMemo(
    () =>
      activeFirst.map((item) => {
        const provider = item.provider
        const list = accountsByProvider[provider]
        const account =
          provider === activeProvider
            ? currentAccount
            : (list?.find((entry) => entry.isActive) ?? list?.[0])
        const bars = selectSidebarQuotaBars(account?.rateLimits ?? item)
        const percent = bars.length ? Math.min(...bars.map((bar) => bar.remainingPercent)) : null
        return { provider, bars, percent, label: account?.label }
      }),
    [activeFirst, activeProvider, accountsByProvider, currentAccount]
  )
  const focus = focusedProvider ?? activeProvider
  const orderedProviders = useMemo(() => providerFirst(providers, focus), [providers, focus])

  if (!hasAccounts) {
    return null
  }

  const totalAccounts = Math.max(
    1,
    providers.reduce((sum, item) => sum + (accountsByProvider[item.provider]?.length ?? 0), 0)
  )
  const barLabels: Record<SidebarQuotaBarWindow, string> = {
    short: t('sidebar.quotaCard.short', '5h limit'),
    weekly: t('sidebar.quotaCard.weekly', 'Weekly limit'),
    monthly: t('sidebar.quotaCard.monthly', 'Monthly limit')
  }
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

  const handleRingEnter = (provider: Provider): void => {
    clearHoverTimers()
    if (pinQuotaSummary || popoverMode === 'switcher') {
      return
    }
    setFocusedProvider(provider)
    if (popoverMode === 'summary') {
      return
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

  const handleRingClick = (provider: Provider): void => {
    if (popoverMode === 'switcher' && focus === provider) {
      closePopover()
    } else {
      setFocusedProvider(provider)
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

  const summaryProps = {
    activeProvider,
    currentAccount,
    accountsByProvider,
    avatarUrl,
    totalAccounts,
    now,
    isPinned: pinQuotaSummary,
    onTogglePin: handleTogglePin
  }
  const pinnedCard = pinQuotaSummary ? (
    <div
      data-sidebar-pinned-quota-card=""
      className="mb-1.5 animate-in fade-in-0 slide-in-from-bottom-1 duration-200 ease-out"
    >
      <SidebarAccountSummaryCard
        variant="pinned"
        {...summaryProps}
        providers={activeFirst}
        onOpenSwitcher={() => {
          setFocusedProvider(activeProvider)
          openSwitcher()
        }}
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
      <Popover open={isPopoverOpen} onOpenChange={closePopover}>
        <PopoverAnchor asChild>
          <div
            ref={anchorRef}
            className="sidebar-quota-rings flex max-w-[max(22px,calc(100%-9rem))] shrink-0 flex-wrap items-center justify-end gap-1.5"
          >
            {rings.map(({ provider, label, bars, percent }) => {
              const name = getProviderDisplayName(provider)
              const title = [
                label && label !== name ? `${name} · ${label}` : name,
                ...bars.map((bar) => {
                  const reset = resetTitle(bar, now, locale, t)
                  return `${barLabels[bar.window]}: ${bar.remainingPercent}%${reset ? ` · ${reset}` : ''}`
                })
              ].join('\n')
              return (
                <button
                  key={provider}
                  type="button"
                  data-sidebar-account-switcher={provider}
                  data-critical={(percent !== null && percent < CRITICAL_PERCENT) || undefined}
                  title={title}
                  aria-label={percent === null ? title : `${name} · ${percent}%`}
                  aria-haspopup="dialog"
                  aria-expanded={isPopoverOpen && focus === provider}
                  style={{ color: percent === null ? undefined : ringColor(percent) }}
                  onMouseEnter={() => handleRingEnter(provider)}
                  onMouseLeave={scheduleSummaryClose}
                  onClick={() => handleRingClick(provider)}
                  className="group/ring relative grid size-[22px] shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="relative grid size-full place-items-center transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/ring:-translate-y-px group-hover/ring:scale-[1.12] group-active/ring:scale-[0.94]!">
                    {percent !== null && <QuotaMicroRing percent={percent} />}
                    <span className="text-worktree-sidebar-foreground">
                      <ProviderIcon provider={provider} size={11} />
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </PopoverAnchor>
        <PopoverContent
          onInteractOutside={(event) => {
            if (event.target instanceof Node && anchorRef.current?.contains(event.target)) {
              event.preventDefault()
            }
          }}
          side="top"
          align="end"
          sideOffset={8}
          tone="source-picker"
          data-sidebar-quota-popover=""
          data-sidebar-quota-popover-mode={popoverMode}
          onMouseEnter={clearHoverTimers}
          onMouseLeave={scheduleSummaryClose}
          onOpenAutoFocus={(event) => {
            if (popoverMode === 'summary') {
              event.preventDefault()
            }
          }}
          onEscapeKeyDown={() => {
            anchorRef.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus()
          }}
          className={cn(
            'max-w-[calc(100vw-1rem)] transition-[width,opacity] duration-200 ease-out',
            popoverMode === 'summary' ? 'w-[272px]' : 'w-[360px]'
          )}
        >
          {popoverMode === 'summary' ? (
            <SidebarAccountSummaryCard
              variant="popover"
              focusedProvider={focus}
              {...summaryProps}
              providers={orderedProviders}
              onOpenSwitcher={openSwitcher}
            />
          ) : (
            <SidebarAccountPopoverCard
              key={focus}
              providers={orderedProviders}
              activeProvider={focus}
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
