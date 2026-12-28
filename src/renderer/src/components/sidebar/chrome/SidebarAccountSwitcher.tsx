import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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
  SIDEBAR_QUOTA_RING_ICON_SIZE,
  SIDEBAR_QUOTA_RING_SIZE,
  SidebarQuotaRingButton
} from './SidebarQuotaMicroRing'
import { usePinQuotaSummary } from './sidebar-quota-pin-storage'
import { useSidebarAccountSwitcher } from './use-sidebar-account-switcher'
import {
  selectSidebarQuotaBars,
  selectSidebarQuotaRingBar,
  type SidebarQuotaBarWindow
} from './sidebar-account-weekly-quota'
import { EMPTY_ACTIVE_QUOTA_PROVIDERS } from '@/components/status-bar/usage/active-quota-providers'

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
    activeProviders = EMPTY_ACTIVE_QUOTA_PROVIDERS,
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
      return [
        {
          provider: undefined,
          bars: [],
          selectedBar: null,
          isActive: false,
          percent: null,
          label: billingLabel
        }
      ]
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
      const isActive = activeProviders.has(provider)
      const selectedBar = selectSidebarQuotaRingBar(bars, isActive)
      return {
        provider,
        bars,
        selectedBar,
        isActive,
        percent: selectedBar ? selectedBar.remainingPercent : null,
        label: account?.label
      }
    })
  }, [
    activeFirst,
    activeProvider,
    activeProviders,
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
    activeProviders,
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
            className="sidebar-quota-rings flex min-w-6 flex-wrap items-center justify-end gap-1"
          >
            {rings.map(({ provider, label, bars, selectedBar, isActive, percent }) => (
              <SidebarQuotaRingButton
                key={provider ?? unmeteredAgent}
                provider={provider}
                unmeteredAgent={unmeteredAgent}
                name={provider ? getProviderDisplayName(provider) : agentLabel}
                label={label}
                bars={bars}
                selectedBar={selectedBar}
                isActive={isActive}
                percent={percent}
                showRing={percent !== null || Boolean(sessionProvider || unmeteredAgent)}
                expanded={isPopoverOpen && focus === provider}
                barLabels={barLabels}
                now={now}
                locale={locale}
                t={t}
                onMouseEnter={() => handleRingEnter(provider)}
                onMouseLeave={scheduleSummaryClose}
                onClick={() => handleRingClick(provider)}
              />
            ))}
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
