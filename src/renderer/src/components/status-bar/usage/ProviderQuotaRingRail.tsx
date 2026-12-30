import React, { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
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
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { useStatusBarController } from '../composition/use-status-bar-controller'
import {
  buildProviderQuotaAccountMap,
  type ProviderQuotaAccountEntry
} from './provider-quota-ring-accounts'
import { ProviderQuotaRingItem } from './ProviderQuotaRingItem'
import {
  useActiveSessionQuotaAccounts,
  useSystemDefaultQuotaEmails
} from './use-active-session-quota-accounts'
import { syncActiveSessionProviderAccountSwitch } from '@/lib/provider-accounts/active-session-provider-account-sync'
import { useActiveQuotaProviders } from './active-quota-providers'

export function ProviderQuotaRingRailView({
  providers,
  accountsByProvider,
  activeProviders,
  orientation = 'vertical',
  isRefreshing = false,
  isSwitchingAccount = false,
  onRefresh,
  onManageProvider,
  onHoverOpen,
  onSwitchAccount
}: {
  providers: readonly ProviderRateLimits[]
  accountsByProvider?: Partial<Record<ProviderRateLimits['provider'], ProviderQuotaAccountEntry[]>>
  activeProviders?: ReadonlySet<ProviderRateLimits['provider']>
  orientation?: 'vertical' | 'horizontal'
  isRefreshing?: boolean
  isSwitchingAccount?: boolean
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
            isActive={activeProviders?.has(provider.provider) ?? false}
            isRefreshing={isRefreshing}
            isSwitchingAccount={isSwitchingAccount}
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
  const activeProviders = useActiveQuotaProviders()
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
    systemDefaultEmails: systemEmails.emails,
    systemDefaultIdentities: systemEmails.identities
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
      const previousAccounts = antigravityAccounts
      setSwitchingProvider(provider)
      setAntigravityAccounts((current) =>
        current ? { ...current, selectedAccountId: accountId, activeAccountId: accountId } : current
      )
      void callAntigravityAccounts({ kind: 'local' }, { runtime: 'host' }, 'Select', accountId)
        .then(async (next) => {
          setAntigravityAccounts(next)
          await syncActiveSessionProviderAccountSwitch({ provider: 'antigravity', accountId })
          controller.handleRefresh()
        })
        .catch((cause: unknown) => {
          setAntigravityAccounts(previousAccounts)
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
        await syncActiveSessionProviderAccountSwitch({ provider, accountId, host: runtimeTarget })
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
      activeProviders={activeProviders}
      orientation={orientation}
      isRefreshing={controller.isRefreshing}
      isSwitchingAccount={switchingProvider !== null}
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
