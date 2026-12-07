import React, { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import {
  selectClaudeProviderAccount,
  selectCodexProviderAccount
} from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { useStatusBarController } from '../composition/use-status-bar-controller'
import { selectRecommendedSwitchAccountId } from './provider-quota-card-groups'
import { ProviderQuotaPopoverCard } from './ProviderQuotaPopoverCard'
import { ProviderQuotaRing, selectProviderQuotaRingPair } from './ProviderQuotaRing'
import {
  buildProviderQuotaAccountMap,
  type ProviderQuotaAccountEntry
} from './provider-quota-ring-accounts'
import {
  useActiveSessionQuotaAccounts,
  useSystemDefaultQuotaEmails
} from './use-active-session-quota-accounts'

const HOVER_OPEN_DELAY_MS = 140
const HOVER_CLOSE_DELAY_MS = 200

function ProviderQuotaRingItem({
  provider,
  accounts,
  side,
  ringSize,
  triggerSizeClass,
  isRefreshing,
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
  isRefreshing: boolean
  onRefresh?: () => void
  onManageProvider?: (provider: ProviderRateLimits['provider']) => void
  onHoverOpen?: (provider: ProviderRateLimits['provider']) => void
  onSwitchAccount?: (provider: ProviderRateLimits['provider'], accountId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)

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
        setPinned(true)
        setOpen(true)
        onHoverOpen?.(provider.provider)
      }
    },
    [clearTimers, pinned, onHoverOpen, provider.provider]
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

  const activeAccount = accounts.find((account) => account.isActive) ?? accounts[0]
  const displayedLimits = activeAccount?.rateLimits ?? provider
  const pair = selectProviderQuotaRingPair(displayedLimits)
  const name = getProviderDisplayName(provider.provider)
  const accountCount = accounts.length
  const hasRecommendedSwitch =
    accountCount > 1 && selectRecommendedSwitchAccountId(accounts) !== null

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-provider-quota-ring={provider.provider}
          data-pinned={pinned ? 'true' : undefined}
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
            isFetching={displayedLimits.status === 'fetching' || isRefreshing}
            size={ringSize}
          />
          {accountCount > 1 ? (
            <span
              aria-hidden
              title={
                hasRecommendedSwitch ? t('modelRoute.recommendedSwitch', '建议切换') : undefined
              }
              className={cn(
                'pointer-events-none absolute -bottom-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[9px] font-semibold leading-none tabular-nums ring-2 ring-background transition-colors',
                hasRecommendedSwitch
                  ? 'bg-emerald-500 text-white'
                  : 'border border-border/80 bg-popover text-muted-foreground'
              )}
            >
              {accountCount}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align="end"
        sideOffset={10}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="max-h-[78vh] w-[368px] overflow-y-auto rounded-xl p-0 text-xs scrollbar-sleek"
      >
        <ProviderQuotaPopoverCard
          provider={provider}
          accounts={accounts}
          isRefreshing={isRefreshing}
          onRefresh={onRefresh}
          onManageProvider={onManageProvider}
          onSwitchAccount={onSwitchAccount}
        />
      </PopoverContent>
    </Popover>
  )
}

export function ProviderQuotaRingRailView({
  providers,
  accountsByProvider,
  orientation = 'vertical',
  isRefreshing = false,
  onRefresh,
  onManageProvider,
  onHoverOpen,
  onSwitchAccount
}: {
  providers: readonly ProviderRateLimits[]
  accountsByProvider?: Partial<Record<ProviderRateLimits['provider'], ProviderQuotaAccountEntry[]>>
  orientation?: 'vertical' | 'horizontal'
  isRefreshing?: boolean
  onRefresh?: () => void
  onManageProvider?: (provider: ProviderRateLimits['provider']) => void
  onHoverOpen?: (provider: ProviderRateLimits['provider']) => void
  onSwitchAccount?: (provider: ProviderRateLimits['provider'], accountId: string) => void
}): React.JSX.Element | null {
  if (providers.length === 0) {
    return null
  }
  const side = orientation === 'vertical' ? 'right' : 'top'
  const ringSize = orientation === 'vertical' ? 36 : 32
  const triggerSizeClass = orientation === 'vertical' ? 'size-10' : 'size-8'
  return (
    <div
      data-provider-quota-ring-rail={orientation}
      className={cn(
        'flex items-center',
        orientation === 'vertical' ? 'flex-col gap-2' : 'flex-row flex-wrap gap-1.5'
      )}
    >
      {providers.map((provider) => {
        const accounts = accountsByProvider?.[provider.provider] ?? [
          { id: provider.provider, label: '', isActive: true, rateLimits: provider }
        ]
        return (
          <ProviderQuotaRingItem
            key={provider.provider}
            provider={provider}
            accounts={accounts}
            side={side}
            ringSize={ringSize}
            triggerSizeClass={triggerSizeClass}
            isRefreshing={isRefreshing}
            onRefresh={onRefresh}
            onManageProvider={onManageProvider}
            onHoverOpen={onHoverOpen}
            onSwitchAccount={onSwitchAccount}
          />
        )
      })}
    </div>
  )
}

export function ProviderQuotaRingRail({
  orientation = 'vertical'
}: {
  orientation?: 'vertical' | 'horizontal'
}): React.JSX.Element | null {
  const t = useTranslate()
  const controller = useStatusBarController(false)
  const settings = useAppStore((s) => s.settings)
  const fetchSettings = useAppStore((s) => s.fetchSettings)
  const fetchInactiveCodexAccountUsage = useAppStore((s) => s.fetchInactiveCodexAccountUsage)
  const fetchInactiveClaudeAccountUsage = useAppStore((s) => s.fetchInactiveClaudeAccountUsage)
  const [antigravityAccounts, setAntigravityAccounts] = useState<AntigravityAccountState | null>(
    null
  )
  const { activeSessionId, accounts: sessionActiveAccounts } = useActiveSessionQuotaAccounts()
  const [switchingProvider, setSwitchingProvider] = useState<ProviderRateLimits['provider'] | null>(
    null
  )

  const hasAntigravity = Boolean(
    controller?.rosterProviders.some((item) => item.provider === 'antigravity')
  )
  const hasCodex = Boolean(controller?.rosterProviders.some((item) => item.provider === 'codex'))
  const hasClaude = Boolean(controller?.rosterProviders.some((item) => item.provider === 'claude'))
  const systemEmails = useSystemDefaultQuotaEmails(hasCodex, hasClaude)

  const loadAntigravityAccounts = useCallback((): void => {
    void callAntigravityAccounts({ kind: 'local' }, { runtime: 'host' }, 'List')
      .then((next) => setAntigravityAccounts(next))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (hasAntigravity) {
      loadAntigravityAccounts()
    }
  }, [hasAntigravity, activeSessionId, loadAntigravityAccounts])

  useEffect(() => {
    if (hasCodex) {
      void fetchInactiveCodexAccountUsage()
    }
  }, [hasCodex, fetchInactiveCodexAccountUsage])

  useEffect(() => {
    if (hasClaude) {
      void fetchInactiveClaudeAccountUsage()
    }
  }, [hasClaude, fetchInactiveClaudeAccountUsage])

  if (!controller || controller.rosterProviders.length === 0) {
    return null
  }
  const systemDefaultLabel = t('auto.components.settings.accounts.systemDefault', 'System Default')
  const accountsByProvider = buildProviderQuotaAccountMap({
    providers: controller.rosterProviders,
    rateLimits: controller.ownerUsage.rateLimits,
    settings,
    antigravityAccounts,
    sessionActiveAccounts,
    systemDefaultLabel,
    systemDefaultEmails: systemEmails.emails
  })
  const handleHoverOpen = (provider: ProviderRateLimits['provider']): void => {
    if (provider === 'codex') {
      void fetchInactiveCodexAccountUsage()
      systemEmails.refresh('codex')
    } else if (provider === 'claude') {
      void fetchInactiveClaudeAccountUsage()
      systemEmails.refresh('claude')
    } else if (provider === 'antigravity') {
      loadAntigravityAccounts()
    }
  }
  const handleSwitchAccount = (
    provider: ProviderRateLimits['provider'],
    accountId: string
  ): void => {
    if (switchingProvider !== null) {
      return
    }
    if (provider === 'antigravity') {
      setSwitchingProvider(provider)
      void callAntigravityAccounts({ kind: 'local' }, { runtime: 'host' }, 'Select', accountId)
        .then((next) => {
          setAntigravityAccounts(next)
          controller.handleRefresh()
        })
        .catch((cause: unknown) => {
          toast.error(
            cause instanceof Error
              ? cause.message
              : t('statusBar.usage.quickSwitchFailed', 'Failed to switch account.')
          )
        })
        .finally(() => setSwitchingProvider(null))
      return
    }
    if (provider !== 'codex' && provider !== 'claude') {
      return
    }
    const runtimeTarget = controller.ownerUsage.owner?.target ?? { kind: 'local' as const }
    const usageTarget =
      provider === 'claude'
        ? controller.ownerUsage.rateLimits.claudeTarget
        : controller.ownerUsage.rateLimits.codexTarget
    const selectedAccountId =
      accountId === HOST_SYSTEM_DEFAULT_USAGE_IDS[provider] ? null : accountId
    setSwitchingProvider(provider)
    const request =
      provider === 'claude'
        ? selectClaudeProviderAccount(runtimeTarget, {
            accountId: selectedAccountId,
            runtime: usageTarget.runtime,
            wslDistro: usageTarget.wslDistro
          })
        : selectCodexProviderAccount(runtimeTarget, {
            accountId: selectedAccountId,
            runtime: usageTarget.runtime,
            wslDistro: usageTarget.wslDistro
          })
    void request
      .then(async () => {
        if (runtimeTarget.kind === 'local') {
          await fetchSettings()
        }
        controller.handleRefresh()
        toast.success(
          t('statusBar.usage.quickSwitchDone', 'Switched to an account with available quota.')
        )
      })
      .catch((cause: unknown) => {
        toast.error(
          cause instanceof Error
            ? cause.message
            : t('statusBar.usage.quickSwitchFailed', 'Failed to switch account.')
        )
      })
      .finally(() => setSwitchingProvider(null))
  }
  return (
    <ProviderQuotaRingRailView
      providers={controller.rosterProviders}
      accountsByProvider={accountsByProvider}
      orientation={orientation}
      isRefreshing={controller.isRefreshing}
      onRefresh={() => {
        if (hasAntigravity) {
          loadAntigravityAccounts()
        }
        void controller.handleRefresh()
      }}
      onManageProvider={(provider) => controller.handleOpenProviderAccounts(provider)}
      onHoverOpen={handleHoverOpen}
      onSwitchAccount={handleSwitchAccount}
    />
  )
}
