import React, { useMemo, useRef, useState } from 'react'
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
import { SidebarAccountMenuContent } from './SidebarAccountMenuContent'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarUpdateIconButton } from './SidebarUpdateIconButton'

/** Bottom-row identity trigger for the signed-in Tavro account (or signed-out sign-in entry). */
export function SidebarTavroAccountMenu(): React.JSX.Element {
  const t = useTranslate()
  const [identityOpen, setIdentityOpen] = useState(false)
  const [open, setOpen] = useState(false)
  const [popoverView, setPopoverView] = useState<'menu' | 'updates'>('menu')
  const updateCenterState = useAgentCliUpdateCenterState(open && popoverView === 'updates', {
    forceCheckOnOpen: true
  })
  const [surface, setSurface] = useState<'environment' | 'about' | null>(null)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [pinnedQuotaSlot, setPinnedQuotaSlot] = useState<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const signedIn = useAppStore((state) => state.tavroProfileAuthStatus?.state === 'connected')
  const cloud = useAppStore((state) => state.tavroProfileAuthStatus?.cloud)
  const fallbackName = t('auto.components.settings.tavroAccount.account', 'Tavro account')
  const account = useMemo(
    () => (signedIn ? resolveTavroAccountIdentity(cloud, fallbackName) : null),
    [signedIn, cloud, fallbackName]
  )
  const triggerLabel = account
    ? account.name
    : t('sidebar.accountMenu.signInToTavro', 'Sign in to Tavro')
  const show = (next: typeof surface): void => {
    setOpen(false)
    setSurface(next)
  }
  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setPopoverView('menu')
    }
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
      <div data-sidebar-settings-row="" className="flex min-h-10 items-center gap-1.5">
        <Popover open={identityOpen} onOpenChange={setIdentityOpen}>
          <PopoverTrigger asChild>
            <button
              ref={triggerRef}
              type="button"
              data-sidebar-tavro-account-button=""
              data-sidebar-tavro-account-state={account ? 'signed-in' : 'signed-out'}
              aria-label={triggerLabel}
              title={triggerLabel}
              className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-sm font-medium text-worktree-sidebar-foreground/80 transition-colors hover:bg-worktree-sidebar-accent data-[state=open]:bg-worktree-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {account ? (
                <TavroProfileAvatar
                  name={account.name}
                  avatarUrl={account.avatarUrl}
                  className="size-[26px] text-[11px]"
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
          <PopoverContent side="top" align="start" sideOffset={8} className="w-64">
            <SidebarAccountMenuContent
              section="identity"
              onOpenTavroAccount={() => {
                setIdentityOpen(false)
                openTavroAccountSettings()
              }}
              onSignOut={() => {
                setIdentityOpen(false)
                setSignOutOpen(true)
              }}
            />
          </PopoverContent>
        </Popover>
        <SidebarAccountSwitcher pinnedSlot={pinnedQuotaSlot} />
        <Popover open={open} onOpenChange={handleOpenChange}>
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
            collisionPadding={popoverView === 'updates' ? 8 : undefined}
            role={popoverView === 'updates' ? 'region' : undefined}
            aria-label={
              popoverView === 'updates' ? t('agentCliUpdate.centerTitle', '更新中心') : undefined
            }
            data-update-center-popover={popoverView === 'updates' ? '' : undefined}
            className={
              popoverView === 'updates'
                ? 'w-[360px] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl p-0 shadow-xl'
                : 'w-64'
            }
          >
            {popoverView === 'updates' ? (
              <UpdateCenterPanel
                state={updateCenterState}
                onBeforeOpenSettings={() => handleOpenChange(false)}
                onOpenChangelog={() => {
                  handleOpenChange(false)
                  openStartupChangelogCard()
                }}
              />
            ) : (
              <SidebarAccountMenuContent
                section="settings"
                onOpenSettings={() => {
                  handleOpenChange(false)
                  openSettingsFromAccountMenu()
                }}
                onOpenEnvironment={() => show('environment')}
                onOpenAbout={() => show('about')}
                onOpenUpdates={() => setPopoverView('updates')}
                onAddAccount={() => {
                  handleOpenChange(false)
                  openProviderAccountsSettings()
                }}
              />
            )}
          </PopoverContent>
        </Popover>
        <SidebarUpdateIconButton />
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
