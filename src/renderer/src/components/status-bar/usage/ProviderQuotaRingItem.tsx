import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { selectRecommendedSwitchAccountId } from './provider-quota-card-groups'
import { ProviderQuotaPopoverCard } from './ProviderQuotaPopoverCard'
import {
  countAvailableQuotaAccounts,
  hasAnySettledQuotaAccount,
  type ProviderQuotaAccountEntry
} from './provider-quota-ring-accounts'
import {
  isProviderQuotaFetchFailed,
  ProviderQuotaRing,
  selectDynamicProviderQuotaRingPair
} from './ProviderQuotaRing'

const HOVER_OPEN_DELAY_MS = 140
const HOVER_CLOSE_DELAY_MS = 200

export function ProviderQuotaRingItem({
  provider,
  accounts,
  side,
  ringSize,
  triggerSizeClass,
  isActive = false,
  isRefreshing,
  isSwitchingAccount = false,
  onRefresh,
  onManageProvider,
  onHoverOpen,
  onSwitchAccount
}: {
  provider: ProviderRateLimits
  accounts: readonly ProviderQuotaAccountEntry[]
  side: 'right' | 'top'
  ringSize: number
  triggerSizeClass: string
  isActive?: boolean
  isRefreshing: boolean
  isSwitchingAccount?: boolean
  onRefresh?: () => void
  onManageProvider?: (provider: ProviderRateLimits['provider']) => void
  onHoverOpen?: (provider: ProviderRateLimits['provider']) => void
  onSwitchAccount?: (provider: ProviderRateLimits['provider'], accountId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [lockedMaxHeight, setLockedMaxHeight] = useState<number | null>(null)
  const popoverContentRef = useRef<HTMLDivElement | null>(null)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const restoreTriggerFocusRef = useRef(false)

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const focusPopover = useCallback(() => {
    const content = popoverContentRef.current
    const accountPicker = content?.querySelector<HTMLButtonElement>('[role="combobox"]')
    ;(accountPicker ?? content)?.focus()
  }, [])

  const handlePointerEnter = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (pinned || open) {
      return
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      setOpen(true)
      onHoverOpen?.(provider.provider)
    }, HOVER_OPEN_DELAY_MS)
  }, [pinned, open, onHoverOpen, provider.provider])

  const handlePointerLeave = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (pinned) {
      return
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setOpen(false)
    }, HOVER_CLOSE_DELAY_MS)
  }, [pinned])

  const handleTriggerClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      clearTimers()
      if (pinned) {
        setPinned(false)
        setOpen(false)
      } else {
        restoreTriggerFocusRef.current = true
        setPinned(true)
        setOpen(true)
        onHoverOpen?.(provider.provider)
        if (event.detail === 0) {
          window.requestAnimationFrame(focusPopover)
        }
      }
    },
    [clearTimers, pinned, onHoverOpen, provider.provider, focusPopover]
  )

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      clearTimers()
      setOpen(nextOpen)
      if (!nextOpen) {
        setPinned(false)
      }
    },
    [clearTimers]
  )

  const pinPopover = useCallback(() => {
    clearTimers()
    restoreTriggerFocusRef.current = true
    setPinned(true)
  }, [clearTimers])

  const activeAccount = accounts.find((account) => account.isActive) ?? accounts[0]
  const displayedLimits = activeAccount?.rateLimits ?? provider
  const pair = selectDynamicProviderQuotaRingPair(displayedLimits, isActive)
  const isFailed = isProviderQuotaFetchFailed(displayedLimits)
  const name = getProviderDisplayName(provider.provider)
  const windowLabel =
    pair.activeWindow === 'short'
      ? t('sidebar.quotaCard.short', '5h limit')
      : pair.activeWindow === 'weekly'
        ? t('sidebar.quotaCard.weekly', 'Weekly limit')
        : pair.activeWindow === 'monthly'
          ? t('sidebar.quotaCard.monthly', 'Monthly limit')
          : null
  const ringTitle = windowLabel
    ? isActive
      ? `${name} · ${t('sidebar.quotaCard.ringShowingActive', 'Showing: {{window}} (in use)', { window: windowLabel })}`
      : `${name} · ${t('sidebar.quotaCard.ringShowingIdle', 'Showing: {{window}} (idle)', { window: windowLabel })}`
    : name
  const totalAccounts = accounts.length
  const availableAccountCount = countAvailableQuotaAccounts(accounts)
  const showAccountBadge = totalAccounts > 1 && hasAnySettledQuotaAccount(accounts)
  const hasRecommendedSwitch =
    showAccountBadge &&
    availableAccountCount > 0 &&
    selectRecommendedSwitchAccountId(accounts) !== null

  useLayoutEffect(() => {
    if (!open || side !== 'right') {
      setLockedMaxHeight(null)
      return
    }
    const raf = window.requestAnimationFrame(() => {
      const node = popoverContentRef.current
      if (!node) {
        return
      }
      const rect = node.getBoundingClientRect()
      const available = Math.max(220, Math.floor(window.innerHeight - rect.top - 12))
      setLockedMaxHeight((prev) => prev ?? available)
    })
    return () => window.cancelAnimationFrame(raf)
  }, [open, side])

  const cornerNumberToneClass =
    availableAccountCount <= 0
      ? 'text-muted-foreground/75'
      : hasRecommendedSwitch
        ? 'text-status-success'
        : availableAccountCount === 1
          ? 'text-status-warning-text'
          : 'text-status-success'

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-provider-quota-ring={provider.provider}
          data-quota-window={pair.activeWindow ?? undefined}
          data-quota-provider-active={isActive ? 'true' : undefined}
          data-pinned={pinned ? 'true' : undefined}
          title={ringTitle}
          aria-label={`${name} — ${t('modelRoute.quotaRingAction', '查看或固定额度面板')}`}
          aria-expanded={open}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onClick={handleTriggerClick}
          className={cn(
            'relative inline-flex cursor-pointer items-center justify-center rounded-full transition-all duration-150 hover:bg-accent/80 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            open && 'bg-accent/70 ring-1 ring-border/80',
            triggerSizeClass
          )}
        >
          <ProviderQuotaRing
            provider={provider.provider}
            outerUsedPercent={pair.outerUsedPercent}
            innerUsedPercent={pair.innerUsedPercent}
            hasReading={pair.hasReading}
            isFailed={isFailed}
            isFetching={displayedLimits.status === 'fetching' || isRefreshing}
            size={ringSize}
          />
          {showAccountBadge ? (
            <span
              aria-hidden
              data-available-account-count={availableAccountCount}
              title={
                hasRecommendedSwitch ? t('modelRoute.recommendedSwitch', '建议切换') : undefined
              }
              className={cn(
                'pointer-events-none absolute -bottom-0.5 -right-0.5 text-[10px] leading-none font-bold tabular-nums select-none transition-colors',
                cornerNumberToneClass
              )}
            >
              {availableAccountCount}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={popoverContentRef}
        tone="quota"
        aria-label={`${name} · ${t('statusBar.quotaPopover.quota', 'Quota')}`}
        side={side}
        align="start"
        alignOffset={side === 'right' ? (totalAccounts > 1 ? -220 : -48) : 0}
        collisionPadding={12}
        sideOffset={10}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onPointerDownCapture={pinPopover}
        onFocusCapture={pinPopover}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (pinned) {
            focusPopover()
          }
        }}
        onCloseAutoFocus={(event) => {
          // Hover previews must not move focus away from the editor when they disappear.
          if (!restoreTriggerFocusRef.current) {
            event.preventDefault()
          }
          restoreTriggerFocusRef.current = false
        }}
        style={
          lockedMaxHeight
            ? {
                maxHeight: `min(78vh, ${lockedMaxHeight}px, var(--radix-popover-content-available-height))`
              }
            : undefined
        }
        className="max-h-[min(78vh,var(--radix-popover-content-available-height))] w-[400px] max-w-[calc(100vw-24px)]"
      >
        <ProviderQuotaPopoverCard
          provider={provider}
          accounts={accounts}
          isRefreshing={isRefreshing}
          isSwitchingAccount={isSwitchingAccount}
          onRefresh={onRefresh}
          onClose={() => handleOpenChange(false)}
          onManageProvider={onManageProvider}
          onSwitchAccount={onSwitchAccount}
        />
      </PopoverContent>
    </Popover>
  )
}
