import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { useNow } from '@/lib/window-activity/use-now'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import {
  publishAntigravityAccountState,
  subscribeAntigravityAccountState
} from '@/components/native-chat/session/options/controls/use-antigravity-provider-sources'
import { trackAntigravityAccountSwitch } from '@/components/native-chat/session/options/controls/antigravity-account-switch-gate'
import { syncActiveSessionProviderAccountSwitch } from '@/lib/provider-accounts/active-session-provider-account-sync'
import {
  selectClaudeProviderAccount,
  selectCodexProviderAccount
} from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { useStatusBarController } from '@/components/status-bar/composition/use-status-bar-controller'
import {
  buildProviderQuotaAccountMap,
  type ProviderQuotaAccountEntry
} from '@/components/status-bar/usage/provider-quota-ring-accounts'
import {
  isProviderQuotaFetchFailed,
  selectProviderQuotaRingPair
} from '@/components/status-bar/usage/ProviderQuotaRing'
import {
  useActiveSessionQuotaAccounts,
  useSystemDefaultQuotaEmails
} from '@/components/status-bar/usage/use-active-session-quota-accounts'
import { useTranslate } from '@/i18n/use-translate'

export function useSidebarAccountSwitcher(open: boolean, setOpen: (open: boolean) => void) {
  const t = useTranslate()
  const now = useNow(60_000)
  const controller = useStatusBarController(false)
  const settings = useAppStore((s) => s.settings)
  const fetchSettings = useAppStore((s) => s.fetchSettings)
  const fetchInactiveCodexAccountUsage = useAppStore((s) => s.fetchInactiveCodexAccountUsage)
  const fetchInactiveClaudeAccountUsage = useAppStore((s) => s.fetchInactiveClaudeAccountUsage)
  const [selectedProvider, setSelectedProvider] = useState<ProviderRateLimits['provider'] | null>(
    null
  )
  const [antigravityAccounts, setAntigravityAccounts] = useState<AntigravityAccountState | null>(
    null
  )
  const [switchingProvider, setSwitchingProvider] = useState<ProviderRateLimits['provider'] | null>(
    null
  )
  const { activeSessionId, accounts: sessionActiveAccounts } = useActiveSessionQuotaAccounts()

  const providers = controller?.rosterProviders ?? []
  const hasAntigravity = providers.some((item) => item.provider === 'antigravity')
  const hasCodex = providers.some((item) => item.provider === 'codex')
  const hasClaude = providers.some((item) => item.provider === 'claude')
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
    if (!hasAntigravity) {
      return
    }
    return subscribeAntigravityAccountState((next) => {
      setAntigravityAccounts(next)
    })
  }, [hasAntigravity])

  useEffect(() => {
    if (hasCodex && open) {
      void fetchInactiveCodexAccountUsage()
    }
  }, [hasCodex, open, fetchInactiveCodexAccountUsage])

  useEffect(() => {
    if (hasClaude && open) {
      void fetchInactiveClaudeAccountUsage()
    }
  }, [hasClaude, open, fetchInactiveClaudeAccountUsage])

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen)
    if (nextOpen) {
      if (hasAntigravity) {
        loadAntigravityAccounts()
      }
      if (hasCodex) {
        void fetchInactiveCodexAccountUsage()
        systemEmails.refresh('codex')
      }
      if (hasClaude) {
        void fetchInactiveClaudeAccountUsage()
        systemEmails.refresh('claude')
      }
    }
  }

  const handleSwitchAccount = (
    provider: ProviderRateLimits['provider'],
    accountId: string
  ): void => {
    if (switchingProvider !== null || !controller) {
      return
    }
    if (provider === 'antigravity') {
      const previousAccounts = antigravityAccounts
      setSwitchingProvider(provider)
      setAntigravityAccounts((current) =>
        current ? { ...current, selectedAccountId: accountId, activeAccountId: accountId } : current
      )
      void trackAntigravityAccountSwitch(
        callAntigravityAccounts({ kind: 'local' }, { runtime: 'host' }, 'Select', accountId)
      )
        .then(async (next) => {
          setAntigravityAccounts(next)
          publishAntigravityAccountState(next, { invalidateModels: true })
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
          await syncActiveSessionProviderAccountSwitch({ provider, accountId })
        }
        // Why: CC Switch session routes exist only on the local host; remote owners keep their own sessions.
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

  const hasRoster = Boolean(controller && providers.length > 0)
  const fallbackRateLimits: ProviderRateLimits = {
    provider: 'codex',
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null,
    status: 'idle'
  }
  const systemDefaultLabel = t('auto.components.settings.accounts.systemDefault', 'System Default')
  const accountsByProvider = controller
    ? buildProviderQuotaAccountMap({
        providers,
        rateLimits: controller.ownerUsage.rateLimits,
        settings,
        antigravityAccounts,
        sessionActiveAccounts,
        systemDefaultLabel,
        systemDefaultEmails: systemEmails.emails
      })
    : {}
  const sessionProvider = providers.find(
    ({ provider }) =>
      (provider === 'codex' || provider === 'claude' || provider === 'antigravity') &&
      sessionActiveAccounts[provider]
  )?.provider
  const activeProvider: ProviderRateLimits['provider'] =
    open && selectedProvider && providers.some((p) => p.provider === selectedProvider)
      ? selectedProvider
      : (sessionProvider ??
        (providers.some((p) => p.provider === 'antigravity')
          ? 'antigravity'
          : (providers[0]?.provider ?? 'codex')))
  const activeProviderRateLimits =
    providers.find((p) => p.provider === activeProvider) ?? providers[0] ?? fallbackRateLimits
  const providerAccounts: ProviderQuotaAccountEntry[] = hasRoster
    ? (accountsByProvider[activeProvider] ?? [
        {
          id: activeProvider,
          label: getProviderDisplayName(activeProvider),
          isActive: true,
          rateLimits: activeProviderRateLimits
        }
      ])
    : []
  const currentAccount: ProviderQuotaAccountEntry = hasRoster
    ? (providerAccounts.find((entry) => entry.isActive) ??
      providerAccounts[0] ?? {
        id: activeProvider,
        label: getProviderDisplayName(activeProvider),
        isActive: true,
        rateLimits: activeProviderRateLimits
      })
    : {
        id: 'tavro',
        label: t('sidebar.accountMenu.fallbackName', 'Tavro'),
        isActive: true,
        canSwitch: false,
        rateLimits: fallbackRateLimits
      }
  const activeRingPair = selectProviderQuotaRingPair(currentAccount.rateLimits)
  const activeRingFailed = isProviderQuotaFetchFailed(currentAccount.rateLimits)
  const primaryUsedPercent = activeRingPair.outerUsedPercent ?? activeRingPair.innerUsedPercent
  const remainingPercent =
    hasRoster && activeRingPair.hasReading && primaryUsedPercent !== null
      ? Math.max(0, Math.min(100, Math.round(100 - primaryUsedPercent)))
      : null

  return {
    now,
    controller,
    providers,
    hasRoster,
    hasAntigravity,
    activeProvider,
    activeProviderRateLimits,
    providerAccounts,
    currentAccount,
    activeRingPair,
    activeRingFailed,
    remainingPercent,
    isRefreshing: controller?.isRefreshing ?? false,
    isSwitching: switchingProvider !== null,
    setSelectedProvider,
    handleOpenChange,
    handleSwitchAccount,
    handleRefresh: () => {
      if (!controller) {
        return
      }
      if (hasAntigravity) {
        loadAntigravityAccounts()
      }
      void controller.handleRefresh()
    }
  }
}
