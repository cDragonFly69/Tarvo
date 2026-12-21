import React, { useMemo } from 'react'
import {
  ChevronRight,
  Info,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  UserRound
} from 'lucide-react'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { resolveTavroAccountIdentity } from '@/lib/tavro-account-display'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { nativeChatShowsPixelCompanion } from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'
import {
  openProviderAccountsSettings,
  openTavroAccountSettings
} from './sidebar-account-navigation'

function MenuRow({
  icon,
  label,
  hint,
  item,
  onClick
}: {
  icon: React.ReactNode
  label: string
  hint?: React.ReactNode
  item: string
  onClick?: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-account-menu-item={item}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent"
    >
      <span className="grid size-4 shrink-0 place-items-center text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint ? (
        <span
          data-account-menu-hint={item}
          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
        >
          {hint}
        </span>
      ) : null}
    </button>
  )
}

export function SidebarAccountMenuContent({
  section,
  onOpenSettings,
  onOpenEnvironment,
  onOpenAbout,
  onOpenUpdates,
  onOpenTavroAccount,
  onAddAccount,
  onSignOut
}: {
  section?: 'identity' | 'settings'
  onOpenSettings?: () => void
  onOpenEnvironment?: () => void
  onOpenAbout?: () => void
  onOpenUpdates?: () => void
  onOpenTavroAccount?: () => void
  onAddAccount?: () => void
  onSignOut?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const settingsShortcut = useOptionalShortcutLabel('app.settings')
  const showPet = useAppStore((state) => nativeChatShowsPixelCompanion(state.settings))
  const updateSettings = useAppStore((state) => state.updateSettings)
  const signedIn = useAppStore((state) => state.tavroProfileAuthStatus?.state === 'connected')
  const cloud = useAppStore((state) => state.tavroProfileAuthStatus?.cloud)
  const fallbackName = t('auto.components.settings.tavroAccount.account', 'Tavro account')
  const account = useMemo(
    () => (signedIn ? resolveTavroAccountIdentity(cloud, fallbackName) : null),
    [signedIn, cloud, fallbackName]
  )
  const updateState = useAgentCliUpdateCenterState(false)
  const updateStatus = updateState.updateStatus
  const appUpdateVersion =
    updateStatus.state === 'available' || updateStatus.state === 'downloaded'
      ? updateStatus.version
      : null
  const updateHint = appUpdateVersion
    ? `v${appUpdateVersion}`
    : updateState.totalUpdateCount > 0
      ? String(updateState.totalUpdateCount)
      : null

  const togglePet = (): void => {
    void updateSettings({ nativeChatPixelCompanion: !showPet }).catch(() => {})
  }
  const openAccount = onOpenTavroAccount ?? openTavroAccountSettings
  const openAddAccount = onAddAccount ?? openProviderAccountsSettings

  return (
    <div data-sidebar-settings-menu="" className="flex flex-col">
      {section !== 'settings' &&
        (account ? (
          <div data-sidebar-tavro-account-card="" className="px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <TavroProfileAvatar
                name={account.name}
                avatarUrl={account.avatarUrl}
                className="size-8 text-xs"
              />
              <div className="min-w-0 flex-1">
                <div
                  data-sidebar-tavro-account-card-name=""
                  className="truncate text-[13px] font-medium leading-tight"
                  title={account.name}
                >
                  {account.name}
                </div>
                {account.email && account.email !== account.name ? (
                  <div
                    data-sidebar-tavro-account-card-email=""
                    className="truncate text-2xs text-muted-foreground"
                    title={account.email}
                  >
                    {account.email}
                  </div>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              data-account-menu-manage=""
              onClick={() => openAccount()}
              className="mt-2 flex w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-left text-2xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <span>{t('sidebar.accountMenu.manageAccount', 'Manage account')}</span>
              <ChevronRight className="size-3.5 shrink-0" aria-hidden />
            </button>
          </div>
        ) : (
          <div
            data-sidebar-tavro-account-signed-out=""
            className="mb-1 rounded-xl border border-dashed border-border/70 px-2.5 py-2"
          >
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden
                className="grid size-8 shrink-0 place-items-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground"
              >
                <UserRound className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium leading-tight">
                  {t('sidebar.accountMenu.notSignedInTitle', 'Not signed in to Tavro')}
                </div>
                <div className="mt-0.5 text-2xs leading-snug text-muted-foreground">
                  {t(
                    'sidebar.accountMenu.notSignedInDescription',
                    'Sign in to use Artifacts, Tavro Relay, and other cloud features.'
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              data-account-menu-sign-in=""
              onClick={() => openAccount()}
              className="mt-2 flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-border bg-background text-2xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              <LogIn className="size-3.5" aria-hidden />
              {t('sidebar.accountMenu.goToSignIn', 'Sign in')}
            </button>
          </div>
        ))}
      {section !== 'identity' && (
        <>
          <MenuRow
            item="add-account"
            icon={<Plus className="size-3.5" aria-hidden />}
            label={t('sidebar.accountSwitcher.addShort', 'Add account')}
            onClick={openAddAccount}
          />
          <MenuRow
            item="settings"
            icon={<Settings className="size-3.5" aria-hidden />}
            label={t('sidebar.accountMenu.preferences', 'Preferences')}
            hint={settingsShortcut ?? '⌘,'}
            onClick={onOpenSettings}
          />

          <div className="mt-1.5 flex flex-col gap-0.5 border-t border-border/70 pt-1.5">
            <MenuRow
              item="pet"
              icon={
                showPet ? (
                  <Sparkles className="size-3.5" aria-hidden />
                ) : (
                  <Sparkles className="size-3.5 opacity-50" aria-hidden />
                )
              }
              label={
                showPet
                  ? t('appRail.pet.hide', 'Hide Tavro Pet')
                  : t('appRail.pet.show', 'Show Tavro Pet')
              }
              hint={
                <span
                  aria-hidden
                  className={
                    showPet
                      ? 'flex h-4 w-7 justify-end rounded-full bg-primary p-0.5'
                      : 'flex h-4 w-7 rounded-full bg-muted-foreground/40 p-0.5'
                  }
                >
                  <span className="size-3 rounded-full bg-background" />
                </span>
              }
              onClick={togglePet}
            />
            <MenuRow
              item="environment"
              icon={<ShieldCheck className="size-3.5" aria-hidden />}
              label={t('muyu.environmentCheck.title', 'Environment check')}
              onClick={onOpenEnvironment}
            />
            <MenuRow
              item="updates"
              icon={<RefreshCw className="size-3.5" aria-hidden />}
              label={t('sidebar.accountMenu.checkUpdates', 'Check for updates')}
              hint={
                updateHint ? (
                  <span className="inline-flex items-center gap-1">
                    {!appUpdateVersion ? (
                      <span aria-hidden className="size-1.5 rounded-full bg-primary" />
                    ) : null}
                    {updateHint}
                  </span>
                ) : undefined
              }
              onClick={onOpenUpdates}
            />
            <MenuRow
              item="about"
              icon={<Info className="size-3.5" aria-hidden />}
              label={t('sidebar.accountMenu.about', 'About Tavro')}
              hint={
                updateState.appVersion
                  ? `v${updateState.appVersion.split('-local.')[0]}`
                  : undefined
              }
              onClick={onOpenAbout}
            />
          </div>
        </>
      )}
      {section !== 'settings' && account ? (
        <div className="mt-1.5 border-t border-border/70 pt-1.5">
          <MenuRow
            item="sign-out"
            icon={<LogOut className="size-3.5" aria-hidden />}
            label={t('auto.components.settings.tavroAccount.signOut', 'Sign out')}
            onClick={() => onSignOut?.()}
          />
        </div>
      ) : null}
      {section !== 'identity' && (
        <span className="sr-only" aria-live="polite" data-account-update-status="">
          {updateStatus.state}
        </span>
      )}
    </div>
  )
}
