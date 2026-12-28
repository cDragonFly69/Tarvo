import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { Popover, PopoverContent, PopoverAnchor } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { getUsageProviderAccountsSectionId } from '@/components/status-bar/usage/usage-provider-settings-target'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { SidebarAccountPopoverCard, splitAccountDisplay } from './SidebarAccountPopoverCard'
import { SidebarAccountSummaryCard } from './SidebarAccountSummaryCard'
import {
  QuotaMicroRing,
  quotaRingResetTitle,
  SIDEBAR_QUOTA_CRITICAL_PERCENT,
  SIDEBAR_QUOTA_RING_ICON_SIZE,
  SIDEBAR_QUOTA_RING_SIZE,
  sidebarQuotaRingColor
} from './SidebarQuotaMicroRing'
import { usePinQuotaSummary } from './sidebar-quota-pin-storage'
import { useSidebarAccountSwitcher } from './use-sidebar-account-switcher'
import { selectSidebarQuotaBars, type SidebarQuotaBarWindow } from './sidebar-account-weekly-quota'

export type SidebarQuotaPopoverMode = 'closed' | 'summary' | 'switcher'

export const HOVER_OPEN_DELAY_MS = 180
export const HOVER_CLOSE_DELAY_MS = 220

export { SIDEBAR_QUOTA_RING_ICON_SIZE, SIDEBAR_QUOTA_RING_SIZE }

type Provider = ProviderRateLimits['provider']

function providerFirst(providers: readonly ProviderRateLimits[], first: Provider) {
  return providers.toSorted((a, b) => Number(b.provider === first) - Number(a.provider === first))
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
    sessionProvider,
    unmeteredAgent,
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
  const agentLabel = unmeteredAgent ? getAgentLabel(unmeteredAgent) : null
  const billingLabel =
    unmeteredAgent === 'dsh' ? t('modelRoute.quotaApiBadge', 'Pay-as-you-go') : null
  const rings = useMemo(() => {
    if (unmeteredAgent) {
      return [{ provider: undefined, bars: [], percent: null, label: billingLabel }]
    }
    const visible = sessionProvider
      ? activeFirst.filter((item) => item.provider === sessionProvider)
      : activeFirst
    return visible.map((item) => {
      const provider = item.provider
      const list = accountsByProvider[provider]
      const account =
        provider === activeProvider
          ? currentAccount
          : (list?.find((entry) => entry.isActive) ?? list?.[0])
      const bars = selectSidebarQuotaBars(account?.rateLimits ?? item)
      const percent = bars.length ? Math.min(...bars.map((bar) => bar.remainingPercent)) : null
      return { provider, bars, percent, label: account?.label }
    })
  }, [
    activeFirst,
    activeProvider,
    accountsByProvider,
    currentAccount,
    sessionProvider,
    unmeteredAgent,
    billingLabel
  ])
  const focus = unmeteredAgent ? undefined : (sessionProvider ?? focusedProvider ?? activeProvider)
  const orderedProviders = useMemo(
    () => (focus ? providerFirst(providers, focus) : providers),
    [providers, focus]
  )

  if (!hasAccounts && !unmeteredAgent) {
    return null
  }

  const totalAccounts = providers.reduce(
    (sum, item) => sum + (accountsByProvider[item.provider]?.length ?? 0),
    0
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

  const handleRingEnter = (provider: Provider | undefined): void => {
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

  const handleRingClick = (provider: Provider | undefined): void => {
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
  const pinnedCard =
    pinQuotaSummary && hasAccounts ? (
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
            className="sidebar-quota-rings flex max-w-[max(24px,calc(100%-7.5rem))] has-[~[data-sidebar-update-icon]]:max-w-[max(24px,calc(100%-10rem))] shrink-0 flex-wrap items-center justify-end gap-1.5"
          >
            {rings.map(({ provider, label, bars, percent }) => {
              const name = provider ? getProviderDisplayName(provider) : agentLabel
              const title = [
                label && label !== name ? `${name} · ${label}` : name,
                ...bars.map((bar) => {
                  const reset = quotaRingResetTitle(bar, now, locale, t)
                  return `${barLabels[bar.window]}: ${bar.remainingPercent}%${reset ? ` · ${reset}` : ''}`
                })
              ].join('\n')
              return (
                <button
                  key={provider ?? unmeteredAgent}
                  type="button"
                  data-sidebar-account-switcher={provider ?? unmeteredAgent}
                  data-critical={
                    (percent !== null && percent < SIDEBAR_QUOTA_CRITICAL_PERCENT) || undefined
                  }
                  title={title}
                  aria-label={percent === null ? title : `${name} · ${percent}%`}
                  aria-haspopup="dialog"
                  aria-expanded={isPopoverOpen && focus === provider}
                  style={{ color: percent === null ? undefined : sidebarQuotaRingColor(percent) }}
                  onMouseEnter={() => handleRingEnter(provider)}
                  onMouseLeave={scheduleSummaryClose}
                  onClick={() => handleRingClick(provider)}
                  className="group/ring relative inline-flex size-6 shrink-0 items-center justify-center rounded-full align-middle focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="relative block size-full transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/ring:-translate-y-px group-hover/ring:scale-[1.12] group-active/ring:scale-[0.94]!">
                    {(percent !== null || sessionProvider || unmeteredAgent) && (
                      <QuotaMicroRing percent={percent} />
                    )}
                    <span
                      data-sidebar-quota-ring-icon=""
                      className="pointer-events-none absolute inset-0 flex items-center justify-center text-worktree-sidebar-foreground"
                    >
                      {provider ? (
                        <ProviderIcon
                          provider={provider}
                          size={SIDEBAR_QUOTA_RING_ICON_SIZE}
                          className="block shrink-0"
                        />
                      ) : (
                        <AgentIcon
                          agent={unmeteredAgent}
                          size={SIDEBAR_QUOTA_RING_ICON_SIZE}
                          className="block shrink-0"
                        />
                      )}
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
          {unmeteredAgent && (
            <div
              data-focused=""
              data-account-provider={unmeteredAgent}
              className="m-2 flex items-center gap-2 rounded-lg bg-primary/5 p-2 text-xs font-medium"
            >
              <AgentIcon agent={unmeteredAgent} size={16} />
              {agentLabel}
              {billingLabel && <span className="text-muted-foreground">{billingLabel}</span>}
            </div>
          )}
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
