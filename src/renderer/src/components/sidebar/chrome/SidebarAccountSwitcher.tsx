import React, { useState } from 'react'
import { ChevronsUpDown, UserRound } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ProviderQuotaRing } from '@/components/status-bar/usage/ProviderQuotaRing'
import { AgentEnvironmentSheet } from '@/components/agent-environment/AgentEnvironmentSheet'
import { AboutTavroDialog } from './AboutTavroDialog'
import { SettingsUpdateCenterDialog } from '@/components/settings/general/SettingsUpdateCenterDialog'
import {
  AccountAvatar,
  SidebarAccountPopoverCard,
  splitAccountDisplay
} from './SidebarAccountPopoverCard'
import { useSidebarAccountSwitcher } from './use-sidebar-account-switcher'
import { openSettingsFromAccountMenu } from './sidebar-account-navigation'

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
  const [environmentOpen, setEnvironmentOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [updateCenterOpen, setUpdateCenterOpen] = useState(false)
  const state = useSidebarAccountSwitcher(open, setOpen)
  const {
    now,
    controller,
    hasRoster,
    providers,
    activeProvider,
    providerAccounts,
    currentAccount,
    activeRingPair,
    activeRingFailed,
    remainingPercent,
    isRefreshing,
    isSwitching,
    setSelectedProvider,
    handleOpenChange,
    handleSwitchAccount,
    handleRefresh
  } = state
  const fullAccountLabel = hasRoster
    ? currentAccount.label || getProviderDisplayName(activeProvider)
    : t('sidebar.accountMenu.fallbackLabel', 'Tavro 账号菜单')
  const { primary: primaryAccountName } = splitAccountDisplay(fullAccountLabel)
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
    <>
      <div className={cn('min-w-0 flex-1', className)}>
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-sidebar-account-switcher=""
              data-sidebar-account-fallback={hasRoster ? undefined : 'true'}
              title={fullAccountLabel}
              className={cn(
                'flex h-9 min-h-9 w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-worktree-sidebar-foreground/8',
                open && 'bg-worktree-sidebar-accent'
              )}
            >
              {hasRoster ? (
                <>
                  <AccountAvatar entry={currentAccount} size="sm" />
                  <span
                    data-sidebar-account-name=""
                    className="min-w-0 flex-1 truncate text-[13px] font-medium leading-none text-worktree-sidebar-foreground"
                  >
                    {primaryAccountName}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <ProviderQuotaRing
                      provider={activeProvider}
                      outerUsedPercent={activeRingPair.outerUsedPercent}
                      innerUsedPercent={activeRingPair.innerUsedPercent}
                      hasReading={activeRingPair.hasReading}
                      isFailed={activeRingFailed}
                      size={20}
                      strokeScale={1.25}
                      showSecondary={false}
                    />
                    <span
                      data-sidebar-quota-percent=""
                      className="min-w-6 text-right text-[11px] font-normal tabular-nums text-worktree-sidebar-foreground/75"
                    >
                      {remainingPercent !== null ? `${remainingPercent}%` : '--'}
                    </span>
                  </span>
                  <ChevronsUpDown
                    data-sidebar-account-switch-indicator=""
                    className="size-3 shrink-0 text-worktree-sidebar-foreground/45"
                    aria-hidden
                  />
                </>
              ) : (
                <>
                  <span
                    aria-hidden
                    className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground ring-1 ring-border/60"
                  >
                    <UserRound className="size-3.5" />
                  </span>
                  <span
                    data-sidebar-account-name=""
                    className="min-w-0 flex-1 truncate text-[13px] font-medium leading-none text-worktree-sidebar-foreground"
                  >
                    {t('sidebar.accountMenu.fallbackName', 'Tavro')}
                  </span>
                  <ChevronsUpDown
                    data-sidebar-account-switch-indicator=""
                    className="size-3 shrink-0 text-worktree-sidebar-foreground/45"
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
              currentAccount={currentAccount}
              now={now}
              isRefreshing={isRefreshing}
              isSwitching={isSwitching}
              onSelectProvider={setSelectedProvider}
              onRefresh={handleRefresh}
              onSwitchAccount={handleSwitchAccount}
              onAddAccount={openProviderAccounts}
              onOpenSettings={() => {
                setOpen(false)
                openSettingsFromAccountMenu()
              }}
              onOpenEnvironment={() => {
                setOpen(false)
                setEnvironmentOpen(true)
              }}
              onOpenAbout={() => {
                setOpen(false)
                setAboutOpen(true)
              }}
              onOpenUpdates={() => {
                setOpen(false)
                setUpdateCenterOpen(true)
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
      {environmentOpen ? (
        <AgentEnvironmentSheet
          agent="claude"
          target={{ kind: 'local' }}
          allowAgentSelection
          onClose={() => setEnvironmentOpen(false)}
        />
      ) : null}
      <AboutTavroDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      <SettingsUpdateCenterDialog
        open={updateCenterOpen}
        onOpenChange={setUpdateCenterOpen}
        forceCheckOnOpen
      />
    </>
  )
}
