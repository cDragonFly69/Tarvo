import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Download,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Settings,
  TriangleAlert,
  UserRound
} from 'lucide-react'
import { toast } from 'sonner'
import { AgentEnvironmentSheet } from '@/components/agent-environment/AgentEnvironmentSheet'
import { useAppStore } from '@/store/index'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import type { TavroProfileCloudSummary } from '../../../../shared/tavro-profiles/tavro-profiles'
import { normalizeProfileAvatarUrl } from '../../../../shared/tavro-profiles/profile-avatar-url'
import { nativeChatShowsPixelCompanion } from '../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { useTranslate } from '@/i18n/use-translate'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { HelpMenuController } from '@/components/sidebar/chrome/help-menu-controller'
import { TavroProfileSignOutConfirmDialog } from '@/components/tavro-profiles/TavroProfileSignOutConfirmDialog'
import { getTitlebarSidebarToggle } from '@/app-shell/chrome/titlebar-sidebar-toggle-ref'
import { refocusTriggerIfFocusLost } from './AppRailCustomizeMenu'
import { AppRailButton } from './AppRailButton'

const LOCAL_ENVIRONMENT_TARGET = { kind: 'local' } as const

export type AppRailAccount = {
  name: string
  email: string | undefined
  initial: string
  avatarUrl?: string
}

/** How the signed-in account reads on the rail: its name (else email, else `fallbackName`) and that name's initial. */
export function appRailAccount(
  cloud: TavroProfileCloudSummary | undefined,
  fallbackName: string
): AppRailAccount {
  const email = cloud?.email.trim() || undefined
  const name = cloud?.displayName?.trim() || email || fallbackName
  // Array.from so an initial outside the BMP (an emoji, CJK extension) stays one whole character.
  const initial = (Array.from(name)[0] ?? '?').toLocaleUpperCase()
  const avatarUrl = normalizeProfileAvatarUrl(cloud?.avatarUrl)
  return { name, email, initial, ...(avatarUrl ? { avatarUrl } : {}) }
}

function AccountAvatar({
  account,
  className
}: {
  account: AppRailAccount
  className: string
}): React.JSX.Element {
  return (
    <TavroProfileAvatar name={account.name} avatarUrl={account.avatarUrl} className={className} />
  )
}

function TavroPetMenuIcon({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 3C8.5 3 6 8.5 6 14a6 6 0 0 0 12 0c0-5.5-2.5-11-6-11Z" />
      <circle cx="9.8" cy="13.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.2" cy="13.5" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** Account identity stays on the rail; Settings remains inside its menu. */
export function AppRailAccountMenu({
  help,
  settingsActive,
  onOpenSettings,
  tabStop
}: {
  help: HelpMenuController
  settingsActive: boolean
  onOpenSettings: () => void
  tabStop: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const signedIn = useAppStore((s) => s.tavroProfileAuthStatus?.state === 'connected')
  // A stable store reference, so the rail re-renders only when the auth status changes.
  const cloud = useAppStore((s) => s.tavroProfileAuthStatus?.cloud)
  const fallbackName = t('auto.components.settings.tavroAccount.account', 'Tavro account')
  const account = useMemo(
    () => (signedIn ? appRailAccount(cloud, fallbackName) : null),
    [signedIn, cloud, fallbackName]
  )
  const canSignIn = useAppStore((s) => s.tavroProfileAuthStatus?.configured === true)
  const showTavroPet = useAppStore((s) => nativeChatShowsPixelCompanion(s.settings))
  const reconnect = useAppStore((s) => s.tavroProfileAuthStatus?.state === 'reconnect-required')
  const signingIn = useAppStore((s) => Boolean(s.tavroProfileSignInProgress))
  const settingsShortcut = useOptionalShortcutLabel('app.settings')
  // The sign-out dialog opens from a menu row, so it has no trigger of its own to hand focus back to.
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const viewAtOpenRef = useRef<string | null>(null)
  // The account button, or, if the rail went away while the dialog was open, the titlebar's sidebar toggle (the same
  // fallback the rail uses when it unmounts with focus).
  const signOutReturnTarget = (): HTMLElement | null =>
    triggerRef.current?.isConnected ? triggerRef.current : getTitlebarSidebarToggle()
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [environmentOpen, setEnvironmentOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [checkPending, setCheckPending] = useState(false)
  const checkingFromMenuRef = useRef(false)
  const updateStatus = useAppStore((s) => s.updateStatus)
  const isCheckingUpdates = checkPending || updateStatus.state === 'checking'
  useEffect(() => {
    if (!checkingFromMenuRef.current || checkPending || updateStatus.state === 'checking') {
      return
    }
    checkingFromMenuRef.current = false
    setMenuOpen(false)
  }, [checkPending, updateStatus.state])
  const handleCheckForUpdates = (): void => {
    if (isCheckingUpdates) {
      return
    }
    checkingFromMenuRef.current = true
    setCheckPending(true)
    void window.api.updater
      .check()
      .catch((error: unknown) => {
        checkingFromMenuRef.current = false
        toast.error(error instanceof Error ? error.message : String(error))
      })
      .finally(() => setCheckPending(false))
  }

  const settingsLabel = t('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')
  const label = t('appRail.account', 'Account')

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

  const face = account ? (
    <AccountAvatar account={account} className="size-9 text-sm" />
  ) : (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-muted-foreground/45 bg-background/60 text-muted-foreground transition-colors group-hover/account:border-foreground/45 group-hover/account:text-foreground group-data-[state=open]/account:border-foreground/50 group-data-[state=open]/account:text-foreground group-aria-[current=page]/account:border-foreground/50 group-aria-[current=page]/account:text-foreground"
    >
      <UserRound size={20} strokeWidth={1.9} />
    </span>
  )

  return (
    <>
      <DropdownMenu
        modal={false}
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open)
          if (open) {
            viewAtOpenRef.current = useAppStore.getState().activeView
          } else {
            checkingFromMenuRef.current = false
          }
        }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <AppRailButton
                ref={triggerRef}
                itemId="account"
                label={label}
                active={settingsActive}
                tabStop={tabStop}
                icon={face}
                className="group/account"
              />
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            <span className="flex max-w-60 items-center gap-1.5">
              {account ? (
                <span className="truncate">{account.name}</span>
              ) : (
                <span>{canSignIn ? t('appRail.signIn', 'Sign in') : label}</span>
              )}
            </span>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          side="right"
          align="end"
          sideOffset={8}
          density="comfortable"
          className="w-64"
          onCloseAutoFocus={(event) => {
            // Why: Settings and Keyboard Shortcuts open the settings page, which focuses its search (or the deep-linked
            // pane). Radix refocuses the trigger in a timeout after closing, which could land after the page's own
            // focus; yielding lets the page keep it.
            if (
              useAppStore.getState().activeView === 'settings' &&
              viewAtOpenRef.current !== 'settings'
            ) {
              event.preventDefault()
            }
            // If nothing took focus a frame later, hand it back to the button: a deep link (Keyboard Shortcuts) turns
            // off the page's search autofocus and its pane takes none, and a click on blank space leaves the body.
            refocusTriggerIfFocusLost(triggerRef.current)
          }}
        >
          {account ? (
            <div className="flex min-w-0 items-center gap-3 px-2.5 py-2.5">
              <AccountAvatar account={account} className="size-10 text-base" />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium" title={account.name}>
                  {account.name}
                </div>
                {account.email && account.email !== account.name ? (
                  <div className="truncate text-[13px] text-muted-foreground" title={account.email}>
                    {account.email}
                  </div>
                ) : null}
              </div>
            </div>
          ) : canSignIn ? (
            <DropdownMenuItem
              disabled={signingIn}
              onSelect={() => void useAppStore.getState().connectCurrentTavroProfile()}
            >
              {signingIn ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <LogIn className="size-3.5" />
              )}
              {signingIn
                ? t('auto.components.TavroSignInProgress.signingIn', 'Signing in…')
                : reconnect
                  ? t('auto.components.settings.tavroAccount.signInAgain', 'Sign in again')
                  : t('appRail.signIn', 'Sign in')}
            </DropdownMenuItem>
          ) : null}
          {account || canSignIn ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem
            onSelect={() => {
              void useAppStore
                .getState()
                .updateSettings({ nativeChatPixelCompanion: !showTavroPet })
            }}
          >
            <TavroPetMenuIcon className="size-3.5" />
            {showTavroPet
              ? t('appRail.pet.hide', 'Hide Tavro Pet')
              : t('appRail.pet.show', 'Show Tavro Pet')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={onOpenSettings}
            aria-current={settingsActive ? 'page' : undefined}
          >
            <Settings className="size-3.5" />
            {settingsLabel}
            {settingsShortcut ? (
              <DropdownMenuShortcut>{settingsShortcut}</DropdownMenuShortcut>
            ) : null}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setEnvironmentOpen(true)}>
            <TriangleAlert className="size-3.5 text-status-warning-text" />
            {t('agentEnvironment.open', 'Environment check')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={isCheckingUpdates}
            onSelect={(event) => {
              event.preventDefault()
              handleCheckForUpdates()
            }}
          >
            <RefreshCw className={isCheckingUpdates ? 'size-3.5 animate-spin' : 'size-3.5'} />
            <span className="flex-1 truncate">
              {isCheckingUpdates
                ? t('appRail.updates.checking', '正在检查更新…')
                : t('appRail.updates.check', '检查更新')}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpen(false)
              useAppStore.getState().setAgentCliUpdateCenterOpen(true)
            }}
          >
            <Download className="size-3.5" />
            <span className="flex-1 truncate">
              {t('appRail.updates.cliCenter', 'CLI 版本与更新')}
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {help.items}
          {account ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setSignOutOpen(true)}>
                <LogOut className="size-3.5" />
                {t('auto.components.settings.tavroAccount.signOut', 'Sign out')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {environmentOpen ? (
        <AgentEnvironmentSheet
          agent="claude"
          target={LOCAL_ENVIRONMENT_TARGET}
          allowAgentSelection
          onClose={() => setEnvironmentOpen(false)}
        />
      ) : null}
      <TavroProfileSignOutConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        onConfirm={() => void confirmSignOut()}
        signingOut={signingOut}
        returnFocusTo={signOutReturnTarget}
      />
    </>
  )
}
