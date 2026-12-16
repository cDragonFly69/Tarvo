import React, { useMemo, useState } from 'react'
import { ChevronsUpDown, UserRound } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { getUsageProviderAccountsSectionId } from '@/components/status-bar/usage/usage-provider-settings-target'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  AccountAvatar,
  SidebarAccountPopoverCard,
  splitAccountDisplay
} from './SidebarAccountPopoverCard'
import { SidebarAccountQuotaBars } from './SidebarAccountQuotaBars'
import { useSidebarAccountSwitcher } from './use-sidebar-account-switcher'
import { EMPTY_SIDEBAR_QUOTA_BARS, selectSidebarQuotaBars } from './sidebar-account-weekly-quota'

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
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const state = useSidebarAccountSwitcher(setOpen)
  const {
    now,
    controller,
    hasRoster,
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
  const fullAccountLabel = hasRoster
    ? currentAccount.label || getProviderDisplayName(activeProvider)
    : t('sidebar.accountMenu.fallbackLabel', 'Tavro account menu')
  const { primary: primaryAccountName } = splitAccountDisplay(fullAccountLabel)
  const quotaBars = useMemo(
    () =>
      hasRoster ? selectSidebarQuotaBars(currentAccount.rateLimits) : EMPTY_SIDEBAR_QUOTA_BARS,
    [hasRoster, currentAccount.rateLimits]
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

  return (
    <div className={cn('min-w-0 flex-1', className)}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-sidebar-account-switcher=""
            data-sidebar-account-fallback={hasRoster ? undefined : 'true'}
            title={fullAccountLabel}
            className={cn(
              'group flex w-full items-center gap-2.5 rounded-xl border border-worktree-sidebar-foreground/10 bg-white dark:bg-white/5 dark:hover:bg-white/10 px-2.5 py-2 text-left transition-colors hover:bg-worktree-sidebar-foreground/8',
              open && 'bg-worktree-sidebar-accent dark:bg-white/10'
            )}
          >
            {hasRoster ? (
              <>
                <AccountAvatar entry={currentAccount} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span
                    data-sidebar-account-name=""
                    className="min-w-0 truncate text-[13px] font-medium leading-tight text-worktree-sidebar-foreground"
                  >
                    {primaryAccountName}
                  </span>
                  {quotaBars.length > 0 && (
                    <span className="flex items-center gap-2">
                      <SidebarAccountQuotaBars bars={quotaBars} />
                      <SwitchIndicator />
                    </span>
                  )}
                </span>
                {quotaBars.length === 0 && <SwitchIndicator />}
              </>
            ) : (
              <>
                <span
                  aria-hidden
                  className="inline-grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground ring-1 ring-border/60"
                >
                  <UserRound className="size-4" />
                </span>
                <span
                  data-sidebar-account-name=""
                  className="min-w-0 flex-1 truncate text-[13px] font-medium leading-none text-worktree-sidebar-foreground"
                >
                  {t('sidebar.accountMenu.fallbackName', 'Tavro')}
                </span>
                <SwitchIndicator />
              </>
            )}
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
function SwitchIndicator(): React.JSX.Element {
  return (
    <ChevronsUpDown
      data-sidebar-account-switch-indicator=""
      className="size-3.5 shrink-0 text-worktree-sidebar-foreground/45 transition-colors group-hover:text-worktree-sidebar-foreground/80"
      aria-hidden
    />
  )
}
