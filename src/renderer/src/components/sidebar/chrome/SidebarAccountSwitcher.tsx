import React, { useState } from 'react'
import { UserRound } from 'lucide-react'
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
  const { primary: primaryAccountName, email: accountEmail } = splitAccountDisplay(fullAccountLabel)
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
                'flex min-h-12 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-worktree-sidebar-foreground/8',
                open && 'bg-worktree-sidebar-accent'
              )}
            >
              {hasRoster ? (
                <>
                  <AccountAvatar entry={currentAccount} size="md" />
                  <span className="min-w-0 flex-1">
                    <span
                      data-sidebar-account-name=""
                      className="block min-w-0 truncate text-[12.5px] font-semibold leading-tight text-worktree-sidebar-foreground"
                    >
                      {primaryAccountName}
                    </span>
                    {accountEmail ? (
                      <span className="block min-w-0 truncate text-[10.5px] leading-tight text-muted-foreground">
                        {accountEmail}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <ProviderQuotaRing
                      provider={activeProvider}
                      outerUsedPercent={activeRingPair.outerUsedPercent}
                      innerUsedPercent={activeRingPair.innerUsedPercent}
                      hasReading={activeRingPair.hasReading}
                      isFailed={activeRingFailed}
                      size={24}
                      strokeScale={1.15}
                      showSecondary={false}
                    />
                    <span
                      data-sidebar-quota-percent=""
                      className="min-w-7 text-right text-[11px] font-medium tabular-nums text-worktree-sidebar-foreground"
                    >
                      {remainingPercent !== null ? `${remainingPercent}%` : '--'}
                    </span>
                  </span>
                </>
              ) : (
                <>
                  <span
                    aria-hidden
                    className="inline-grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground ring-1 ring-border/60"
                  >
                    <UserRound className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      data-sidebar-account-name=""
                      className="block min-w-0 truncate text-[12.5px] font-semibold leading-tight text-worktree-sidebar-foreground"
                    >
                      {t('sidebar.accountMenu.fallbackName', 'Tavro')}
                    </span>
                    <span className="block min-w-0 truncate text-[10.5px] leading-tight text-muted-foreground">
                      {t('sidebar.accountMenu.fallbackSubtitle', '账号菜单')}
                    </span>
                  </span>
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
