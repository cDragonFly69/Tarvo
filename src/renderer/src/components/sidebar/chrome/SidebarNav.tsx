import React from 'react'
import { Search, SquarePen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from './sidebar-nav-controls'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { SidebarBotsNavEntry } from '../../bots/SidebarBotsNavEntry'
import { SidebarActiveProjectChip, SidebarProjectFilterButton } from './SidebarProjectFilterPopover'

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
  const filterRepoIds = useAppStore((s) => s.filterRepoIds)

  const handleNewSession = (): void => {
    const repoId = filterRepoIds.length === 1 ? filterRepoIds[0] : undefined
    openModal('new-workspace-composer', repoId ? { repoId } : undefined)
  }

  return (
    <div
      className="flex flex-col gap-1 px-2 pt-2 pb-1.5"
      data-contextual-tour-target="sidebar-navigation"
    >
      {/* 1:1 T3 Code top bar: Search + Project Filter Popover + New Session */}
      <div className="flex items-center gap-1">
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
          className="group flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-[13.5px] font-medium tracking-tight text-worktree-sidebar-foreground/65 transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground"
        >
          <Search
            className={`size-4 shrink-0 ${SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME}`}
            strokeWidth={1.75}
          />
          <span className="truncate">
            {t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
          </span>
        </button>
        <SidebarProjectFilterButton />
        <button
          type="button"
          data-sidebar-new-session=""
          onClick={handleNewSession}
          aria-label={t('sidebar.nav.newSession', 'New session')}
          title={t('sidebar.nav.newSession', 'New session')}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-worktree-sidebar-foreground/70 transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground"
        >
          <SquarePen className="size-[17px]" strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      <SidebarActiveProjectChip />
      {botsEnabled ? <SidebarBotsNavEntry onOpenBot={onOpenBot} /> : null}
      <SetupGuideSidebarEntry />
    </div>
  )
})

export default SidebarNav
