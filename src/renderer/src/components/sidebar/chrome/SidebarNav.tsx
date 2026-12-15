import React from 'react'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from './sidebar-nav-controls'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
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

  return (
    <div
      className="flex flex-col gap-1 px-2 pt-2 pb-1"
      data-contextual-tour-target="sidebar-navigation"
    >
      {/* Pure global search bar covering projects and Bot sessions; project controls live on the Projects header. */}
      <div className="flex items-center" data-sidebar-top-search-bar="">
        <button
          type="button"
          onClick={() => openModal('worktree-palette')}
          aria-label={
            botsEnabled
              ? t('bots.palette.sidebarSearchLabel', 'Search bots, workspaces, and browser tabs')
              : t(
                  'auto.components.sidebar.SidebarNav.0c3395fd32',
                  'Search worktrees and browser tabs'
                )
          }
          className="group flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-worktree-sidebar-border/80 bg-worktree-sidebar-foreground/[0.035] px-2.5 text-left text-[13px] font-medium tracking-tight text-worktree-sidebar-foreground/65 transition-colors hover:border-worktree-sidebar-border hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search
            className={`size-3.5 shrink-0 ${SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME}`}
            strokeWidth={1.75}
          />
          <span className="truncate">
            {t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
          </span>
        </button>
      </div>
      {botsEnabled ? <SidebarBotsNavEntry onOpenBot={onOpenBot} /> : null}
      <SetupGuideSidebarEntry />
    </div>
  )
})

export default SidebarNav
