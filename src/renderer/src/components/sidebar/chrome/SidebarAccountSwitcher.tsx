import { ChevronDown } from 'lucide-react'
import codexLight from './codex-light.png'
import codexDark from './codex-dark.png'
import React, { useMemo, useState } from 'react'
import { formatPlanLabel } from '@/components/status-bar/usage/usage-roster-formatting'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { getUsageProviderAccountsSectionId } from '@/components/status-bar/usage/usage-provider-settings-target'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { SidebarAccountPopoverCard, splitAccountDisplay } from './SidebarAccountPopoverCard'
import { SidebarAccountQuotaBars } from './SidebarAccountQuotaBars'
import { useSidebarAccountSwitcher } from './use-sidebar-account-switcher'
import { selectSidebarQuotaBars } from './sidebar-account-weekly-quota'

/**
 * Antigravity-inspired bottom-left Switch Account row + popover with live per-account quota bars.
 */
export function SidebarAccountSwitcher(
  props: {
    className?: string
  } = {}
): React.JSX.Element | null {
  if (typeof window === 'undefined' || !window.api?.preflight) {
    return null
  }
  return <SidebarAccountSwitcherInner {...props} />
}

function SidebarAccountSwitcherInner({
  className
}: {
  className?: string
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const state = useSidebarAccountSwitcher(setOpen)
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
  const providerName = getProviderDisplayName(activeProvider)
  const fullAccountLabel = currentAccount.label || providerName
  const { email } = splitAccountDisplay(fullAccountLabel)
  const profile = useAppStore((s) => s.tavroProfileAuthStatus)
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
  const accountName = email ?? (fullAccountLabel === providerName ? '' : fullAccountLabel)
  const plan = formatPlanLabel(
    currentAccount.planType || currentAccount.rateLimits.planType,
    activeProvider
  )
  const quotaBars = useMemo(
    () => selectSidebarQuotaBars(currentAccount.rateLimits),
    [currentAccount.rateLimits]
  )
  const openProviderAccounts = (provider: ProviderRateLimits['provider']): void => {
    setOpen(false)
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

  if (!hasAccounts) {
    return null
  }

  return (
    <div className={cn('min-w-0 flex-1', className)}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-sidebar-account-switcher=""
            title={fullAccountLabel}
            className={cn(
              'group @container flex w-full flex-col gap-1.5 rounded-lg border-t border-worktree-sidebar-foreground/10 px-2.5 py-2 text-left transition-colors hover:bg-worktree-sidebar-foreground/8',
              open && 'bg-worktree-sidebar-accent dark:bg-white/10'
            )}
          >
            <span className="flex w-full min-w-0 items-center gap-1.5 text-xs leading-4 text-worktree-sidebar-foreground">
              {activeProvider === 'codex' ? (
                <>
                  <img src={codexLight} alt="" className="size-5 dark:hidden" />
                  <img src={codexDark} alt="" className="hidden size-5 dark:block" />
                </>
              ) : (
                <ProviderIcon provider={activeProvider} size={15} />
              )}
              <span className="shrink-0 font-semibold">{providerName}</span>
              {plan && (
                <span className="min-w-0 truncate text-worktree-sidebar-foreground/65">
                  · {plan}
                </span>
              )}
              <ChevronDown
                aria-hidden
                className="ml-auto size-3.5 shrink-0 text-muted-foreground"
              />
            </span>
            {accountName && (
              <span className="flex w-full min-w-0 items-center gap-1.5 text-xs">
                <TavroProfileAvatar
                  name={accountName}
                  avatarUrl={currentAccount.avatarUrl ?? matchingAvatar ?? googleAvatar}
                  className="size-[15px] text-3xs"
                />
                <span
                  data-sidebar-account-name=""
                  className="truncate text-worktree-sidebar-foreground/65"
                >
                  {accountName}
                </span>
              </span>
            )}
            <SidebarAccountQuotaBars bars={quotaBars} now={now} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          tone="source-picker"
          className="w-[360px] max-w-[calc(100vw-1rem)]"
        >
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
        </PopoverContent>
      </Popover>
    </div>
  )
}
