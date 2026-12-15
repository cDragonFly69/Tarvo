import React from 'react'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { SidebarBrandTitle } from '@/app-shell/chrome/SidebarBrandTitle'
import { SidebarModeSlider } from '@/components/code-mode/SidebarModeSlider'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SidebarBotsNavEntry } from '../../bots/SidebarBotsNavEntry'

export function shouldShowMobileButton(
  settings: Partial<Pick<GlobalSettings, 'showMobileButton'>> | null | undefined
): boolean {
  return settings?.showMobileButton !== false
}

export function shouldShowAutomationsButton(
  settings: Partial<Pick<GlobalSettings, 'showAutomationsButton'>> | null | undefined
): boolean {
  return settings?.showAutomationsButton !== false
}

export function shouldShowArtifactsButton(
  settings: Partial<Pick<GlobalSettings, 'showArtifactsButton'>> | null | undefined
): boolean {
  return settings?.showArtifactsButton === true
}

export function shouldShowSkillsButton(
  settings: Partial<Pick<GlobalSettings, 'showSkillsButton'>> | null | undefined
): boolean {
  return settings?.showSkillsButton === true
}

export function shouldShowAgentDashboardButton(
  settings: Partial<Pick<GlobalSettings, 'experimentalAgentDashboardPopout'>> | null | undefined
): boolean {
  return settings?.experimentalAgentDashboardPopout === true
}

const SidebarNav = React.memo(function SidebarNav({ onOpenBot }: { onOpenBot?: () => void }) {
  const t = useTranslate()
  const botsEnabled = useBotsEnabled()
  // Subscribe across this memo boundary; translate still handles pseudo-localization.
  useTranslation()
  const openModal = useAppStore((s) => s.openModal)
  const showBrandTitle = useAppStore((s) => s.settings?.showTitlebarAppName !== false)
  const searchLabel = botsEnabled
    ? t('bots.palette.sidebarSearchLabel', 'Search bots, workspaces, and browser tabs')
    : t('auto.components.sidebar.SidebarNav.0c3395fd32', 'Search worktrees and browser tabs')
  const searchTooltip = t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')

  return (
    <div
      className="flex flex-col gap-1 px-2 pt-2 pb-1"
      data-contextual-tour-target="sidebar-navigation"
    >
      {/* Second topbar row: large mode-aware brand, compact mode slider, and search icon opening the palette modal. */}
      <div className="flex min-w-0 items-center gap-1.5" data-sidebar-brand-row="">
        {showBrandTitle ? <SidebarBrandTitle variant="sidebar" /> : null}
        <SidebarModeSlider />
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-sidebar-search-trigger=""
              className="ml-auto inline-flex size-8 shrink-0 items-center justify-center rounded-md text-worktree-sidebar-foreground/70 transition-colors hover:bg-worktree-sidebar-foreground/[0.08] hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring"
              aria-label={searchLabel}
              onClick={() => openModal('worktree-palette')}
            >
              <Search className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {searchTooltip}
          </TooltipContent>
        </Tooltip>
      </div>
      {botsEnabled ? <SidebarBotsNavEntry onOpenBot={onOpenBot} /> : null}
      <SetupGuideSidebarEntry />
    </div>
  )
})

export default SidebarNav
