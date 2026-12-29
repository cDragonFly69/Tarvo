import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Settings, UserRound } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { resolveTavroAccountIdentity } from '@/lib/tavro-account-display'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { TavroProfileSignOutConfirmDialog } from '@/components/tavro-profiles/TavroProfileSignOutConfirmDialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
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
import { SidebarAccountMenuContent, SidebarSettingsMenuContent } from './SidebarAccountMenuContent'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarUpdateIconButton } from './SidebarUpdateIconButton'

export function SidebarTavroAccountMenu(): React.JSX.Element {
  const t = useTranslate()
  const [popoverView, setPopoverView] = useState<'account' | 'settings' | 'updates' | null>(null)
  const updateCenterState = useAgentCliUpdateCenterState(popoverView === 'updates', {
    forceCheckOnOpen: true
  })
  const [surface, setSurface] = useState<'environment' | 'about' | null>(null)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [pinnedQuotaSlot, setPinnedQuotaSlot] = useState<HTMLDivElement | null>(null)
  const [appBundleUpdated, setAppBundleUpdated] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const appApi = window.api?.app
    if (!appApi?.onAppBundleUpdated || !appApi?.getAppBundleUpdatedState) {
      return
    }
    let active = true
    const markUpdated = (): void => {
      if (active) {
        setAppBundleUpdated(true)
      }
    }
    const unsubscribe = appApi.onAppBundleUpdated(markUpdated)
    void appApi.getAppBundleUpdatedState().then((updated) => {
      if (updated) {
        markUpdated()
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const { updateStatus } = updateCenterState
  const appDownloading = updateStatus.state === 'downloading'
  const appInstalling = updateStatus.state === 'downloaded' && updateStatus.installing === true
  const appDownloaded = updateStatus.state === 'downloaded' && !appInstalling
  const updateReady =
    appDownloaded || updateCenterState.restartRequiredAgents.length > 0 || appBundleUpdated
  const updateDownloading = appDownloading || appInstalling || updateCenterState.cliBusy
  const quotaRingsStacked = updateDownloading || updateReady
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
      <div ref={setPinnedQuotaSlot} data-sidebar-pinned-quota-slot="" />
      <div
        data-sidebar-status-row=""
        data-sidebar-footer-update-phase={
          updateDownloading ? 'downloading' : updateReady ? 'ready' : 'idle'
        }
        className="flex h-8 flex-nowrap items-center justify-between gap-1.5 border-t border-worktree-sidebar-border/45 border-b border-b-worktree-sidebar-border/30 px-0.5 py-1 mb-0.5 empty:hidden"
      >
        <SidebarAccountSwitcher pinnedSlot={pinnedQuotaSlot} stacked={quotaRingsStacked} />
        <SidebarUpdateIconButton appBundleUpdated={appBundleUpdated} />
      </div>
      <div data-sidebar-settings-row="" className="flex h-10 flex-nowrap items-center gap-1">
        <Popover
          open={popoverView === 'account'}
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
              className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-xl px-1.5 py-1 text-left text-sm font-medium text-worktree-sidebar-foreground/80 transition-colors hover:bg-worktree-sidebar-accent data-[state=open]:bg-worktree-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              <span
                data-sidebar-tavro-account-label=""
                className="min-w-0 flex-1 truncate text-[13px] font-medium leading-tight"
              >
                {triggerLabel}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="start"
            sideOffset={8}
            collisionPadding={8}
            tone="menu"
            className="flex max-h-(--radix-popover-content-available-height) w-64 max-w-[calc(100vw-1rem)] flex-col"
          >
            <SidebarAccountMenuContent
              account={account}
              onOpenTavroAccount={() => {
                closeMenu()
                openTavroAccountSettings()
              }}
              onSignOut={() => {
                closeMenu()
                setSignOutOpen(true)
              }}
            />
          </PopoverContent>
        </Popover>
        <Popover
          open={popoverView === 'settings' || popoverView === 'updates'}
          onOpenChange={(open) => setPopoverView(open ? 'settings' : null)}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              data-sidebar-settings-button=""
              title={t('sidebar.accountMenu.preferences', 'Preferences')}
              aria-label={t('sidebar.accountMenu.preferences', 'Preferences')}
              className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-worktree-sidebar-accent hover:text-foreground data-[state=open]:bg-worktree-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Settings aria-hidden className="size-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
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
              <SidebarSettingsMenuContent
                updateState={updateCenterState}
                onOpenSettings={() => {
                  closeMenu()
                  openSettingsFromAccountMenu()
                }}
                onOpenEnvironment={() => show('environment')}
                onOpenAbout={() => show('about')}
                onOpenUpdates={() => setPopoverView('updates')}
                onAddAccount={() => {
                  closeMenu()
                  openProviderAccountsSettings()
                }}
              />
            )}
          </PopoverContent>
        </Popover>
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
