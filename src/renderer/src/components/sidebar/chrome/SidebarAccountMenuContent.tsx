import React from 'react'
import {
  ChevronRight,
  Info,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCw,
  Settings,
  ShieldCheck,
  Sparkles
} from 'lucide-react'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { SwitchIndicator } from '@/components/ui/switch'
import { DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import type { TavroAccountIdentity } from '@/lib/tavro-account-display'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { nativeChatShowsPixelCompanion } from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import type { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'

function MenuRow({
  icon,
  label,
  hint,
  item,
  checked,
  onClick
}: {
  icon: React.ReactNode
  label: string
  hint?: React.ReactNode
  item: string
  checked?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-account-menu-item={item}
      role={checked === undefined ? undefined : 'switch'}
      aria-checked={checked}
      onClick={onClick}
      className="flex min-h-10 pointer-coarse:min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent"
    >
      <span className="grid size-4 shrink-0 place-items-center text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
      {checked !== undefined ? <SwitchIndicator checked={checked} /> : null}
      {hint ? (
        <span
          data-account-menu-hint={item}
          className="max-w-1/2 wrap-anywhere text-xs tabular-nums text-muted-foreground"
        >
          {hint}
        </span>
      ) : null}
    </button>
  )
}

export function SidebarAccountMenuContent({
  account,
  onOpenTavroAccount,
  onSignOut
}: {
  account: TavroAccountIdentity | null
  onOpenTavroAccount: () => void
  onSignOut: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-sidebar-account-menu=""
      className="scrollbar-sleek min-h-0 overflow-y-auto overscroll-contain"
    >
      {account ? (
        <div data-sidebar-tavro-account-card="" className="pb-1">
          <div className="flex min-w-0 items-center gap-2.5 px-2.5 py-2">
            <TavroProfileAvatar
              name={account.name}
              avatarUrl={account.avatarUrl}
              className="size-8 text-xs"
            />
            <div className="min-w-0 flex-1">
              <div
                data-sidebar-tavro-account-card-name=""
                className="wrap-anywhere text-sm font-medium leading-tight"
                title={account.name}
              >
                {account.name}
              </div>
              {account.email && account.email !== account.name ? (
                <div
                  data-sidebar-tavro-account-card-email=""
                  className="wrap-anywhere text-xs text-muted-foreground"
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
            onClick={onOpenTavroAccount}
            className="flex min-h-10 pointer-coarse:min-h-11 w-full items-center justify-between gap-2 rounded-md px-2.5 text-sm transition-colors hover:bg-accent"
          >
            <span>{t('sidebar.accountMenu.manageAccount', 'Manage account')}</span>
            <ChevronRight className="size-4 shrink-0" aria-hidden />
          </button>
        </div>
      ) : (
        <div
          data-sidebar-tavro-account-signed-out=""
          className="flex items-center justify-between gap-2 px-2.5 text-sm"
        >
          <span className="text-muted-foreground">
            {t('sidebar.accountMenu.notSignedInTitle', 'Not signed in to Tavro')}
          </span>
          <button
            type="button"
            data-account-menu-sign-in=""
            onClick={onOpenTavroAccount}
            className="flex min-h-10 pointer-coarse:min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 font-medium hover:bg-accent"
          >
            <LogIn className="size-4" aria-hidden />
            {t('sidebar.accountMenu.goToSignIn', 'Sign in')}
          </button>
        </div>
      )}
      {account ? (
        <div className="border-t border-border pt-1">
          <MenuRow
            item="sign-out"
            icon={<LogOut className="size-4" aria-hidden />}
            label={t('auto.components.settings.tavroAccount.signOut', 'Sign out')}
            onClick={onSignOut}
          />
        </div>
      ) : null}
    </div>
  )
}

export function SidebarSettingsMenuContent({
  updateState,
  onOpenSettings,
  onOpenEnvironment,
  onOpenAbout,
  onOpenUpdates,
  onRestartToUpdate,
  onAddAccount
}: {
  updateState: Pick<
    ReturnType<typeof useAgentCliUpdateCenterState>,
    'appVersion' | 'updateStatus' | 'totalUpdateCount'
  >
  onOpenSettings: () => void
  onOpenEnvironment: () => void
  onOpenAbout: () => void
  onOpenUpdates: () => void
  /** Present only while a newer installed build waits for a restart. */
  onRestartToUpdate?: () => void
  onAddAccount: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const settingsShortcut = useOptionalShortcutLabel('app.settings')
  const showPet = useAppStore((state) => nativeChatShowsPixelCompanion(state.settings))
  const updateSettings = useAppStore((state) => state.updateSettings)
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
    void updateSettings({ nativeChatPixelCompanion: !showPet })
  }

  return (
    <div
      data-sidebar-settings-menu=""
      className="scrollbar-sleek min-h-0 overflow-y-auto overscroll-contain"
    >
      <div className="pb-1">
        <MenuRow
          item="add-account"
          icon={<Plus className="size-4" aria-hidden />}
          label={t('sidebar.accountSwitcher.addShort', 'Add account')}
          onClick={onAddAccount}
        />
        <MenuRow
          item="settings"
          icon={<Settings className="size-4" aria-hidden />}
          label={t('sidebar.accountMenu.preferences', 'Preferences')}
          hint={settingsShortcut && <DropdownMenuShortcut>{settingsShortcut}</DropdownMenuShortcut>}
          onClick={onOpenSettings}
        />
      </div>
      <div className="border-t border-border pt-1">
        <MenuRow
          item="pet"
          icon={<Sparkles className="size-4" aria-hidden />}
          checked={showPet}
          label={
            showPet
              ? t('appRail.pet.hide', 'Hide Tavro Pet')
              : t('appRail.pet.show', 'Show Tavro Pet')
          }
          onClick={togglePet}
        />
        <MenuRow
          item="environment"
          icon={<ShieldCheck className="size-4" aria-hidden />}
          label={t('muyu.environmentCheck.title', 'Environment check')}
          onClick={onOpenEnvironment}
        />
        {onRestartToUpdate ? (
          <MenuRow
            item="restart-to-update"
            icon={<RotateCw className="size-4" aria-hidden />}
            label={t('sidebar.update.restartPill', 'Restart to update')}
            onClick={onRestartToUpdate}
          />
        ) : null}
        <MenuRow
          item="updates"
          icon={<RefreshCw className="size-4" aria-hidden />}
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
          icon={<Info className="size-4" aria-hidden />}
          label={t('sidebar.accountMenu.about', 'About Tavro')}
          hint={
            updateState.appVersion ? `v${updateState.appVersion.split('-local.')[0]}` : undefined
          }
          onClick={onOpenAbout}
        />
      </div>
      <span className="sr-only" aria-live="polite" data-account-update-status="">
        {updateStatus.state}
      </span>
    </div>
  )
}
