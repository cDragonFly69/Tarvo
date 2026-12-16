import React, { useState } from 'react'
import { Settings } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AgentEnvironmentSheet } from '@/components/agent-environment/AgentEnvironmentSheet'
import { SettingsUpdateCenterDialog } from '@/components/settings/general/SettingsUpdateCenterDialog'
import { AboutTavroDialog } from './AboutTavroDialog'
import { openSettingsFromAccountMenu } from './sidebar-account-navigation'
import { SidebarAccountMenuContent } from './SidebarAccountMenuContent'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarUpdateIconButton } from './SidebarUpdateIconButton'

function SidebarSettingsButton(): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [surface, setSurface] = useState<'environment' | 'about' | 'updates' | null>(null)
  const show = (next: typeof surface): void => {
    setOpen(false)
    setSurface(next)
  }
  const label = t('sidebar.accountSwitcher.settings', 'Settings')
  return (
    <>
      <div data-sidebar-settings-row="" className="flex min-h-9 items-center gap-1">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-sidebar-settings-button=""
              aria-label={label}
              className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm font-medium text-worktree-sidebar-foreground/80 transition-colors hover:bg-worktree-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span aria-hidden className="grid size-6 shrink-0 place-items-center">
                <Settings className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate">{label}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" sideOffset={8} className="w-72">
            <SidebarAccountMenuContent
              onOpenSettings={() => {
                setOpen(false)
                openSettingsFromAccountMenu()
              }}
              onOpenEnvironment={() => show('environment')}
              onOpenAbout={() => show('about')}
              onOpenUpdates={() => show('updates')}
            />
          </PopoverContent>
        </Popover>
        <SidebarUpdateIconButton />
      </div>
      {surface === 'environment' ? (
        <AgentEnvironmentSheet
          agent="claude"
          target={{ kind: 'local' }}
          allowAgentSelection
          onClose={() => setSurface(null)}
        />
      ) : null}
      <AboutTavroDialog
        open={surface === 'about'}
        onOpenChange={(value) => {
          if (!value) {
            setSurface(null)
          }
        }}
      />
      <SettingsUpdateCenterDialog
        open={surface === 'updates'}
        onOpenChange={(value) => {
          if (!value) {
            setSurface(null)
          }
        }}
        forceCheckOnOpen
      />
    </>
  )
}

const SidebarToolbar = React.memo(function SidebarToolbar(): React.JSX.Element {
  return (
    <div data-sidebar-toolbar="" className="mt-auto shrink-0 bg-worktree-sidebar px-2 pt-1 pb-1">
      <div data-sidebar-toolbar-row="" className="flex min-h-9 items-center gap-1">
        <SidebarAccountSwitcher />
      </div>
      <SidebarSettingsButton />
    </div>
  )
})
export default SidebarToolbar
