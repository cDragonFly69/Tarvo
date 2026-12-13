import React, { useCallback, useEffect, useState } from 'react'
import { ChevronsUpDown } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useNow } from '@/lib/window-activity/use-now'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import {
  publishAntigravityAccountState,
  subscribeAntigravityAccountState
} from '@/components/native-chat/session/options/controls/use-antigravity-provider-sources'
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
  ProviderQuotaRing,
  selectProviderQuotaRingPair
} from '@/components/status-bar/usage/ProviderQuotaRing'
import {
  useActiveSessionQuotaAccounts,
  useSystemDefaultQuotaEmails
} from '@/components/status-bar/usage/use-active-session-quota-accounts'
import { AccountAvatar, SidebarAccountPopoverCard } from './SidebarAccountPopoverCard'

function splitAccountDisplay(label: string): { primary: string; email: string | null } {
  const trimmed = label.trim()
  const atIndex = trimmed.indexOf('@')
  if (atIndex > 0) {
    return { primary: trimmed.slice(0, atIndex), email: trimmed }
  }
  return { primary: trimmed, email: null }
}

/**
 * Antigravity-inspired bottom-left Switch Account row + popover with live per-account quota bars.
 */
export function SidebarAccountSwitcher(): React.JSX.Element | null {
  const t = useTranslate()
  const now = useNow(60_000)
  const controller = useStatusBarController(false)
  const settings = useAppStore((s) => s.settings)
  const fetchSettings = useAppStore((s) => s.fetchSettings)
  const fetchInactiveCodexAccountUsage = useAppStore((s) => s.fetchInactiveCodexAccountUsage)
  const fetchInactiveClaudeAccountUsage = useAppStore((s) => s.fetchInactiveClaudeAccountUsage)
  const [open, setOpen] = useState(false)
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

  if (!controller || providers.length === 0) {
    return null
  }

  const systemDefaultLabel = t('auto.components.settings.accounts.systemDefault', 'System Default')
  const accountsByProvider = buildProviderQuotaAccountMap({
    providers,
    rateLimits: controller.ownerUsage.rateLimits,
    settings,
    antigravityAccounts,
    sessionActiveAccounts,
    systemDefaultLabel,
    systemDefaultEmails: systemEmails.emails
  })

  const activeProvider: ProviderRateLimits['provider'] =
    selectedProvider && providers.some((p) => p.provider === selectedProvider)
      ? selectedProvider
      : providers.some((p) => p.provider === 'antigravity')
        ? 'antigravity'
        : providers[0]!.provider

  const activeProviderRateLimits =
    providers.find((p) => p.provider === activeProvider) ?? providers[0]!
  const providerAccounts: ProviderQuotaAccountEntry[] = accountsByProvider[activeProvider] ?? [
    {
      id: activeProvider,
      label: getProviderDisplayName(activeProvider),
      isActive: true,
      rateLimits: activeProviderRateLimits
    }
  ]
  const currentAccount = providerAccounts.find((entry) => entry.isActive) ??
    providerAccounts[0] ?? {
      id: activeProvider,
      label: getProviderDisplayName(activeProvider),
      isActive: true,
      rateLimits: activeProviderRateLimits
    }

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
        .then((next) => {
          setAntigravityAccounts(next)
          publishAntigravityAccountState(next, { invalidateModels: true })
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

  const fullAccountLabel = currentAccount.label || getProviderDisplayName(activeProvider)
  const { primary: primaryAccountName, email: accountEmail } = splitAccountDisplay(fullAccountLabel)
  const secondaryEmail =
    accountEmail ??
    (currentAccount.detail && currentAccount.detail.includes('@') ? currentAccount.detail : null)

  return (
    <div className="px-2.5 pt-2 pb-1">
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-sidebar-account-switcher=""
            title={fullAccountLabel}
            className={cn(
              'flex min-h-13 w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-worktree-sidebar-foreground/8',
              open && 'bg-worktree-sidebar-accent'
            )}
          >
            <AccountAvatar entry={currentAccount} size="md" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex min-w-0 items-center justify-between gap-1.5">
                <span className="min-w-0 truncate text-[13px] font-semibold leading-tight text-worktree-sidebar-foreground">
                  {primaryAccountName}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {providers.slice(0, 2).map((provider) => {
                    const pair = selectProviderQuotaRingPair(provider)
                    const failed = isProviderQuotaFetchFailed(provider)
                    return (
                      <ProviderQuotaRing
                        key={provider.provider}
                        provider={provider.provider}
                        outerUsedPercent={pair.outerUsedPercent}
                        innerUsedPercent={pair.innerUsedPercent}
                        hasReading={pair.hasReading}
                        isFailed={failed}
                        size={25}
                        strokeScale={1.3}
                      />
                    )
                  })}
                  <ChevronsUpDown
                    className="size-3.5 shrink-0 text-muted-foreground/80"
                    aria-hidden
                  />
                </span>
              </span>
              {secondaryEmail ? (
                <span className="min-w-0 truncate text-[11px] leading-tight text-muted-foreground">
                  {secondaryEmail}
                </span>
              ) : null}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          className="w-[324px] rounded-2xl border border-border bg-popover p-3 text-popover-foreground shadow-floating"
        >
          <SidebarAccountPopoverCard
            providers={providers}
            activeProvider={activeProvider}
            providerAccounts={providerAccounts}
            now={now}
            isRefreshing={controller.isRefreshing}
            isSwitching={switchingProvider !== null}
            onSelectProvider={setSelectedProvider}
            onRefresh={() => {
              if (hasAntigravity) {
                loadAntigravityAccounts()
              }
              void controller.handleRefresh()
            }}
            onSwitchAccount={handleSwitchAccount}
            onAddAccount={(provider) => {
              setOpen(false)
              controller.handleOpenProviderAccounts(provider)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
