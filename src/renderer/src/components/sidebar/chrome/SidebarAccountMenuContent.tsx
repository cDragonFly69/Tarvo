import React from 'react'
import { Info, RefreshCw, Settings, ShieldCheck, Sparkles } from 'lucide-react'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { nativeChatShowsPixelCompanion } from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'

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
  onClick: () => void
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
  onOpenSettings,
  onOpenEnvironment,
  onOpenAbout,
  onOpenUpdates
}: {
  onOpenSettings: () => void
  onOpenEnvironment: () => void
  onOpenAbout: () => void
  onOpenUpdates: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const settingsShortcut = useOptionalShortcutLabel('app.settings')
  const showPet = useAppStore((state) => nativeChatShowsPixelCompanion(state.settings))
  const updateSettings = useAppStore((state) => state.updateSettings)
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

  return (
    <div data-sidebar-settings-menu="" className="flex flex-col">
      <div className="flex flex-col gap-0.5">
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
              ? t('appRail.pet.hide', '隐藏 Tavro 宠物')
              : t('appRail.pet.show', '显示 Tavro 宠物')
          }
          onClick={togglePet}
        />
        <MenuRow
          item="environment"
          icon={<ShieldCheck className="size-3.5" aria-hidden />}
          label={t('agentEnvironment.open', '环境检测')}
          onClick={onOpenEnvironment}
        />
        <MenuRow
          item="updates"
          icon={<RefreshCw className="size-3.5" aria-hidden />}
          label={t('sidebar.accountMenu.checkUpdates', '检查更新')}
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
          label={t('sidebar.accountMenu.about', '关于 Tavro')}
          hint={
            updateState.appVersion ? `v${updateState.appVersion.split('-local.')[0]}` : undefined
          }
          onClick={onOpenAbout}
        />
      </div>

      <div className="mt-1.5 border-t border-border/70 pt-1.5">
        <MenuRow
          item="settings"
          icon={<Settings className="size-3.5" aria-hidden />}
          label={t('sidebar.accountSwitcher.settings', 'Settings')}
          hint={settingsShortcut ?? '⌘,'}
          onClick={onOpenSettings}
        />
      </div>
      <span className="sr-only" aria-live="polite" data-account-update-status="">
        {updateStatus.state}
      </span>
    </div>
  )
}
