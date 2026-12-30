import React, { useMemo, useRef, useState } from 'react'
import { Settings, UserRound } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { resolveTavroAccountIdentity } from '@/lib/tavro-account-display'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { TavroProfileSignOutConfirmDialog } from '@/components/tavro-profiles/TavroProfileSignOutConfirmDialog'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { EnvironmentCheckDialog } from '@/components/muyu-environment-check/MuyuEnvironmentCheckPanel'
import { UpdateCenterPanel } from '@/components/status-bar/updates/UpdateCenterPanel'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'
import { openStartupChangelogCard } from '@/components/maintenance/update-card/startup-changelog-store'
import { AboutTavroDialog } from './AboutTavroDialog'
import {
  openProviderAccountsSettings,
  openSettingsFromAccountMenu,
  openTavroAccountSettings
} from './sidebar-account-navigation'
import { SidebarAccountMenuContent } from './SidebarAccountMenuContent'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarDeferredRestartBar } from './SidebarDeferredRestartBar'
import { SidebarRestartConfirm } from './SidebarRestartConfirm'
import { useAppBundleRestartPrompt } from './use-app-bundle-restart-prompt'
import { useHasPendingAppUpdate } from '@/app-shell/updates/use-pending-app-update'

export function SidebarTavroAccountMenu(): React.JSX.Element {
  const t = useTranslate()
  const settingsShortcut = useOptionalShortcutLabel('app.settings')
  const [popoverView, setPopoverView] = useState<'account' | 'updates' | null>(null)
  const updateCenterState = useAgentCliUpdateCenterState(popoverView === 'updates', {
    forceCheckOnOpen: true
  })
  const [surface, setSurface] = useState<'environment' | 'about' | null>(null)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [pinnedQuotaSlot, setPinnedQuotaSlot] = useState<HTMLDivElement | null>(null)
  const restartPrompt = useAppBundleRestartPrompt()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const hasPendingUpdate = useHasPendingAppUpdate(restartPrompt.pending)

  const cloud = useAppStore((state) =>
    state.tavroProfileAuthStatus?.state === 'connected'
      ? state.tavroProfileAuthStatus.cloud
      : undefined
  )
  const fallbackName = t('auto.components.settings.tavroAccount.account', 'Tavro account')
  const account = useMemo(
    () => (cloud ? resolveTavroAccountIdentity(cloud, fallbackName) : null),
    [cloud, fallbackName]
  )
  const triggerLabel = account
    ? account.name
    : t('sidebar.accountMenu.signInToTavro', 'Sign in to Tavro')
  const closeMenu = (): void => setPopoverView(null)
  const show = (next: typeof surface): void => {
    closeMenu()
    setSurface(next)
  }
  const confirmSignOut = async (): Promise<void> => {
    if (signingOut) {
      return
    }
    setSigningOut(true)
    const result = await useAppStore.getState().signOutCurrentTavroProfile()
    setSigningOut(false)
    if (result) {
      setSignOutOpen(false)
    }
  }
  const returnFocusTo = (): HTMLElement | null =>
    triggerRef.current?.isConnected ? triggerRef.current : null

  return (
    <>
      {restartPrompt.pending && restartPrompt.deferred && !restartPrompt.open ? (
        <SidebarDeferredRestartBar onRestart={() => restartPrompt.setOpen(true)} />
      ) : null}
      <div ref={setPinnedQuotaSlot} data-sidebar-pinned-quota-slot="" />
      <Popover open={restartPrompt.open} onOpenChange={restartPrompt.setOpen}>
        <PopoverAnchor className="block h-0 w-full" />
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          tone="menu"
          role="status"
          className="w-(--radix-popover-trigger-width)"
          // It opens by itself, so it must not take focus or vanish on an unrelated click.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <SidebarRestartConfirm onClose={restartPrompt.defer} />
        </PopoverContent>
      </Popover>
      <div
        data-sidebar-settings-row=""
        className="flex h-11 flex-nowrap items-center justify-between gap-2"
      >
        <div className="flex min-w-0 flex-1 items-center" data-sidebar-footer-left="">
          <Popover
            open={popoverView !== null}
            onOpenChange={(open) => setPopoverView(open ? 'account' : null)}
          >
            <PopoverTrigger asChild>
              <button
                ref={triggerRef}
                type="button"
                data-sidebar-tavro-account-button=""
                data-sidebar-tavro-account-state={account ? 'signed-in' : 'signed-out'}
                aria-label={triggerLabel}
                title={triggerLabel}
                className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg pr-2 pl-1 text-left text-[13px] font-medium text-worktree-sidebar-foreground/85 transition-colors hover:bg-worktree-sidebar-foreground/[0.06] data-[state=open]:bg-worktree-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {account ? (
                  <TavroProfileAvatar
                    name={account.name}
                    avatarUrl={account.avatarUrl}
                    className="size-[26px] text-2xs"
                  />
                ) : (
                  <span
                    aria-hidden
                    data-sidebar-tavro-account-dashed-avatar=""
                    className="grid size-[26px] shrink-0 place-items-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground"
                  >
                    <UserRound className="size-3.5" />
                  </span>
                )}
                <span data-sidebar-tavro-account-name="" className="min-w-0 flex-1 truncate">
                  {triggerLabel}
                </span>
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="start"
              sideOffset={8}
              collisionPadding={8}
              tone={popoverView === 'updates' ? 'source-picker' : 'menu'}
              role={popoverView === 'updates' ? 'region' : undefined}
              aria-label={
                popoverView === 'updates' ? t('agentCliUpdate.centerTitle', '更新中心') : undefined
              }
              data-update-center-popover={popoverView === 'updates' ? '' : undefined}
              className={
                popoverView === 'updates'
                  ? 'w-[360px] max-w-[calc(100vw-1rem)]'
                  : 'flex max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-1rem)] flex-col'
              }
            >
              {popoverView === 'updates' ? (
                <UpdateCenterPanel
                  state={updateCenterState}
                  onBeforeOpenSettings={closeMenu}
                  onOpenChangelog={() => {
                    closeMenu()
                    openStartupChangelogCard()
                  }}
                  onClose={closeMenu}
                />
              ) : (
                <SidebarAccountMenuContent
                  account={account}
                  updateState={updateCenterState}
                  onOpenTavroAccount={() => {
                    closeMenu()
                    openTavroAccountSettings()
                  }}
                  onAddAccount={() => {
                    closeMenu()
                    openProviderAccountsSettings()
                  }}
                  onOpenEnvironment={() => show('environment')}
                  onOpenAbout={() => show('about')}
                  onOpenUpdates={() => setPopoverView('updates')}
                  onRestartToUpdate={
                    restartPrompt.pending
                      ? () => {
                          closeMenu()
                          restartPrompt.setOpen(true)
                        }
                      : undefined
                  }
                  onSignOut={() => {
                    closeMenu()
                    setSignOutOpen(true)
                  }}
                />
              )}
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex shrink-0 items-center gap-0.5" data-sidebar-footer-right="">
          <SidebarAccountSwitcher pinnedSlot={pinnedQuotaSlot} />
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-sidebar-settings-button=""
                aria-label={t('sidebar.accountMenu.preferences', 'Preferences')}
                onClick={() => {
                  closeMenu()
                  openSettingsFromAccountMenu()
                }}
                className="relative grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Settings aria-hidden className="size-4" strokeWidth={1.75} />
                {hasPendingUpdate ? (
                  <span
                    aria-hidden
                    data-sidebar-update-dot=""
                    className="absolute top-1 right-1 size-2 rounded-full bg-status-warning ring-2 ring-worktree-sidebar"
                  />
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>
              {settingsShortcut
                ? `${t('sidebar.accountMenu.preferences', 'Preferences')} (${settingsShortcut})`
                : t('sidebar.accountMenu.preferences', 'Preferences')}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      {surface === 'environment' ? (
        <EnvironmentCheckDialog onClose={() => setSurface(null)} />
      ) : null}
      <AboutTavroDialog
        open={surface === 'about'}
        onOpenChange={(value) => {
          if (!value) {
            setSurface(null)
          }
        }}
      />
      <TavroProfileSignOutConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        onConfirm={() => void confirmSignOut()}
        signingOut={signingOut}
        returnFocusTo={returnFocusTo}
      />
    </>
  )
}
