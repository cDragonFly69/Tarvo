import React from 'react'
import { Button } from '@/components/ui/button'
import { Search, SquarePen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { SidebarModeBrand } from '@/app-shell/chrome/SidebarModeBrand'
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
  const filterRepoIds = useAppStore((s) => s.filterRepoIds)
  const handleNewSession = React.useCallback((): void => {
    const repoId = filterRepoIds.length === 1 ? filterRepoIds[0] : undefined
    openModal('new-workspace-composer', repoId ? { repoId } : undefined)
  }, [filterRepoIds, openModal])
  const newSessionLabel = t('sidebar.nav.newSession', 'New session')
  const searchLabel = botsEnabled
    ? t('bots.palette.sidebarSearchLabel', 'Search bots, workspaces, and browser tabs')
    : t('auto.components.sidebar.SidebarNav.0c3395fd32', 'Search worktrees and browser tabs')
  const searchTooltip = t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')

  return (
    <div
      className="flex flex-col gap-1 px-2 pt-2 pb-1"
      data-contextual-tour-target="sidebar-navigation"
    >
      <div className="flex min-w-0 items-center gap-1.5" data-sidebar-brand-row="">
        <SidebarModeBrand />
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
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-sidebar-new-session=""
              className="border border-transparent text-muted-foreground hover:border-worktree-sidebar-border/80 hover:bg-worktree-sidebar-foreground/[0.07] hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={newSessionLabel}
              onClick={handleNewSession}
            >
              <SquarePen className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {newSessionLabel}
          </TooltipContent>
        </Tooltip>
      </div>
      {botsEnabled ? <SidebarBotsNavEntry onOpenBot={onOpenBot} /> : null}
      <SetupGuideSidebarEntry />
    </div>
  )
})

export default SidebarNav
