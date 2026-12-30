import React from 'react'
import { Search, SquarePen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { SidebarModeBrand } from '@/app-shell/chrome/SidebarModeBrand'
import { useShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { launchActiveProjectChat } from '@/lib/workspace/creation/project-direct-session-launch'
import { SidebarBotsNavEntry } from '../../bots/SidebarBotsNavEntry'
import { SidebarUsageNavEntry } from '../../stats/kettu-usage/SidebarUsageNavEntry'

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
  const handleNewSession = React.useCallback((): void => {
    const repoId = filterRepoIds.length === 1 ? filterRepoIds[0] : undefined
    if (!launchActiveProjectChat({ repoId, anyProject: true })) {
      openModal('new-workspace-composer', repoId ? { repoId } : undefined)
    }
  }, [filterRepoIds, openModal])
  const newSessionLabel = t('sidebar.nav.newChat', 'New chat')
  const searchAriaLabel = botsEnabled
    ? t('bots.palette.sidebarSearchLabel', 'Search Tbots, workspaces, and browser tabs')
    : t('auto.components.sidebar.SidebarNav.0c3395fd32', 'Search worktrees and browser tabs')
  const searchLabel = t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')
  const searchShortcutLabel = useShortcutLabel('worktree.palette')

  return (
    <div
      className="flex flex-col gap-1 px-2 pt-1.5 pb-1"
      data-contextual-tour-target="sidebar-navigation"
    >
      <div className="flex min-w-0 items-center px-1" data-sidebar-brand-row="">
        <SidebarModeBrand />
      </div>
      <div className="flex flex-col gap-0.5" data-sidebar-primary-actions="">
        <button
          type="button"
          data-sidebar-new-session=""
          className="flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] font-medium text-worktree-sidebar-foreground/85 transition-colors hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring"
          aria-label={newSessionLabel}
          onClick={handleNewSession}
        >
          <SquarePen
            className="size-4 shrink-0 text-worktree-sidebar-foreground/70"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate">{newSessionLabel}</span>
        </button>
        <button
          type="button"
          data-sidebar-search-trigger=""
          className="flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] font-medium text-worktree-sidebar-foreground/85 transition-colors hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring"
          aria-label={searchAriaLabel}
          onClick={() => openModal('worktree-palette')}
        >
          <Search
            className="size-4 shrink-0 text-worktree-sidebar-foreground/70"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate">{searchLabel}</span>
          {searchShortcutLabel ? (
            <kbd
              data-sidebar-search-shortcut=""
              className="shrink-0 font-sans text-[11px] font-normal text-muted-foreground/65"
            >
              {searchShortcutLabel}
            </kbd>
          ) : null}
        </button>
      </div>
      {botsEnabled ? <SidebarBotsNavEntry onOpenBot={onOpenBot} /> : null}
      <SidebarUsageNavEntry onOpenUsage={onOpenBot} />
      <SetupGuideSidebarEntry />
    </div>
  )
})

export default SidebarNav
