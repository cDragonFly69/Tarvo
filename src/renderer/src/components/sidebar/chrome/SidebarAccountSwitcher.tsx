import React, { useMemo, useState } from 'react'
import { ChevronsUpDown, UserRound } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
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
  const state = useSidebarAccountSwitcher(open, setOpen)
  const {
    now,
    controller,
    hasRoster,
    providers,
    activeProvider,
    providerAccounts,
    currentAccount,
    isRefreshing,
    isSwitching,
    setSelectedProvider,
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
      controller.handleOpenProviderAccounts(provider)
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
              'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-worktree-sidebar-foreground/8',
              open && 'bg-worktree-sidebar-accent'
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
                  <SidebarAccountQuotaBars bars={quotaBars} />
                </span>
                <ChevronsUpDown
                  data-sidebar-account-switch-indicator=""
                  className="size-3.5 shrink-0 self-center text-worktree-sidebar-foreground/45"
                  aria-hidden
                />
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
                <ChevronsUpDown
                  data-sidebar-account-switch-indicator=""
                  className="size-3.5 shrink-0 self-center text-worktree-sidebar-foreground/45"
                  aria-hidden
                />
              </>
            )}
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
            isRefreshing={isRefreshing}
            isSwitching={isSwitching}
            onSelectProvider={setSelectedProvider}
            onRefresh={handleRefresh}
            onSwitchAccount={handleSwitchAccount}
            onAddAccount={openProviderAccounts}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
