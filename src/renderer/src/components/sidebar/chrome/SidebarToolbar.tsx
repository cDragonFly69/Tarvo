import React from 'react'
import { Settings } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { openSettingsFromAccountMenu } from './sidebar-account-navigation'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarUpdateIconButton } from './SidebarUpdateIconButton'

function SidebarSettingsButton(): React.JSX.Element {
  const t = useTranslate()
  const shortcut = useOptionalShortcutLabel('app.settings') ?? '⌘,'
  const label = t('sidebar.accountSwitcher.settings', 'Settings')
  const accessibleLabel = t(
    'sidebar.accountSwitcher.settingsWithShortcut',
    'Settings ({{shortcut}})',
    { shortcut }
  )
  return (
    <button
      type="button"
      data-sidebar-settings-button=""
      title={accessibleLabel}
      aria-label={accessibleLabel}
      onClick={() => openSettingsFromAccountMenu()}
      className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] font-medium text-worktree-sidebar-foreground/80 transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        aria-hidden
        className="grid size-6 shrink-0 place-items-center text-worktree-sidebar-foreground/65"
      >
        <Settings className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span
        aria-hidden
        className="shrink-0 text-[10.5px] font-normal tabular-nums text-worktree-sidebar-foreground/45"
      >
        {shortcut}
      </span>
    </button>
  )
}

const SidebarToolbar = React.memo(function SidebarToolbar(): React.JSX.Element {
  return (
    <div data-sidebar-toolbar="" className="mt-auto shrink-0 bg-worktree-sidebar px-2 pt-1 pb-1">
      <div data-sidebar-toolbar-row="" className="flex min-h-9 items-center gap-1">
        <SidebarAccountSwitcher />
        <SidebarUpdateIconButton />
      </div>
      <SidebarSettingsButton />
    </div>
  )
})

export default SidebarToolbar
