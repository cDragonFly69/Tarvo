import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { useSidebarQuotaAgent } from './use-sidebar-quota-agent'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { agentToRateLimitProvider } from '../../../../../shared/agent-usage/rate-limits/agent-rate-limit-lookup'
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
  useActiveSessionQuotaAccounts,
  useSystemDefaultQuotaEmails
} from '@/components/status-bar/usage/use-active-session-quota-accounts'
import { useActiveQuotaProviders } from '@/components/status-bar/usage/active-quota-providers'
import { useTranslate } from '@/i18n/use-translate'
import { filterProvidersWithAddedAccounts } from './sidebar-account-presence'
import { selectSidebarQuotaBars } from './sidebar-account-weekly-quota'
import { switchGrokAccount } from './grok-account-switch'

const EMPTY_PROVIDERS: readonly ProviderRateLimits[] = []

function resolveTightestProvider(
  providers: readonly ProviderRateLimits[],
  accountsByProvider: Partial<Record<ProviderRateLimits['provider'], ProviderQuotaAccountEntry[]>>
): ProviderRateLimits['provider'] | undefined {
  let bestProvider: ProviderRateLimits['provider'] | undefined
  let lowestRemaining = Infinity
  for (const item of providers) {
    const activeAccount =
      accountsByProvider[item.provider]?.find((entry) => entry.isActive) ??
      accountsByProvider[item.provider]?.[0]
    const bars = selectSidebarQuotaBars(activeAccount?.rateLimits ?? item)
    if (bars.length === 0) {
      continue
    }
    const minRemaining = Math.min(...bars.map((bar) => bar.remainingPercent))
    if (minRemaining < lowestRemaining) {
      lowestRemaining = minRemaining
      bestProvider = item.provider
    }
  }
  return bestProvider
}

export function useSidebarAccountSwitcher(setOpen: (open: boolean) => void) {
  const t = useTranslate()
  const now = useNow(60_000)
  const controller = useStatusBarController(false, 'accounts')
  const settings = useAppStore((s) => s.settings)
  const fetchSettings = useAppStore((s) => s.fetchSettings)
  const fetchInactiveCodexAccountUsage = useAppStore((s) => s.fetchInactiveCodexAccountUsage)
  const fetchInactiveClaudeAccountUsage = useAppStore((s) => s.fetchInactiveClaudeAccountUsage)
  const [antigravityAccounts, setAntigravityAccounts] = useState<AntigravityAccountState | null>(
    null
  )
  const [switchingProvider, setSwitchingProvider] = useState<ProviderRateLimits['provider'] | null>(
    null
  )
  const {
    activeSessionId,
    activeAgent,
    accounts: sessionActiveAccounts
  } = useActiveSessionQuotaAccounts()
  const agent = useSidebarQuotaAgent(activeSessionId, activeAgent)
  const activeProviders = useActiveQuotaProviders(now)

  const allProviders = controller?.accountProviders ?? EMPTY_PROVIDERS
  const hasAntigravitySnapshot = allProviders.some((item) => item.provider === 'antigravity')
  const rateLimits = controller?.ownerUsage.rateLimits
  const providers = useMemo(
    () =>
      filterProvidersWithAddedAccounts(allProviders, { settings, rateLimits, antigravityAccounts }),
    [allProviders, settings, rateLimits, antigravityAccounts]
  )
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
    if (hasAntigravitySnapshot) {
      loadAntigravityAccounts()
    }
  }, [hasAntigravitySnapshot, activeSessionId, loadAntigravityAccounts])

  useEffect(() => {
    if (!hasAntigravitySnapshot) {
      return
    }
    return subscribeAntigravityAccountState((next) => {
      setAntigravityAccounts(next)
    })
  }, [hasAntigravitySnapshot])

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
    if (provider === 'grok') {
      switchGrokAccount({
        accountId,
        fetchSettings,
        handleRefresh: controller.handleRefresh,
        setSwitching: (busy) => setSwitchingProvider(busy ? provider : null),
        t
      })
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

  const hasAccounts = Boolean(controller && providers.length > 0)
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
        systemDefaultEmails: systemEmails.emails,
        systemDefaultIdentities: systemEmails.identities
      })
    : {}
  const routedSessionProvider = providers.find(
    ({ provider }) =>
      (provider === 'codex' || provider === 'claude' || provider === 'antigravity') &&
      sessionActiveAccounts[provider]
  )?.provider
  const mappedAgentProvider = agentToRateLimitProvider(agent)
  const sessionProvider = providers.find(
    ({ provider }) => provider === mappedAgentProvider
  )?.provider
  const unmeteredAgent = !sessionProvider && isTuiAgent(agent) ? agent : null
  const activeProvider: ProviderRateLimits['provider'] =
    sessionProvider ??
    routedSessionProvider ??
    resolveTightestProvider(providers, accountsByProvider) ??
    providers[0]?.provider ??
    'codex'
  const activeProviderRateLimits =
    providers.find((p) => p.provider === activeProvider) ?? providers[0] ?? fallbackRateLimits
  const providerAccounts = accountsByProvider[activeProvider]
  const currentAccount: ProviderQuotaAccountEntry = hasAccounts
    ? (providerAccounts?.find((entry) => entry.isActive) ??
      providerAccounts?.[0] ?? {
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

  return {
    now,
    controller,
    providers,
    hasAccounts,
    sessionProvider,
    unmeteredAgent,
    activeProvider,
    activeProviders,
    accountsByProvider,
    currentAccount,
    isRefreshing: controller?.isRefreshing ?? false,
    isSwitching: switchingProvider !== null,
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
