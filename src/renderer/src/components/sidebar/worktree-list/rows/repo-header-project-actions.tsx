import { useTranslation } from 'react-i18next'
import React from 'react'
import { useRepoSshGate } from '@/lib/workspace/catalog/use-repo-ssh-gate'
import {
  CircleX,
  Ellipsis,
  Eye,
  EyeOff,
  FolderInput,
  FolderTree,
  GitBranchPlus,
  // `Shapes` is lucide-react's own export name; exempted in config/oxlint-anti-slop.json.
  Shapes,
  SlidersHorizontal,
  SquarePen,
  Trash2
} from 'lucide-react'
import { useAppStore } from '@/store/index'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { useAgentsOfferedForLaunch } from '@/lib/agent-session/launch/inventory/host-chat-program-acquisition'
import type { ProspectiveWorkspace } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import {
  launchProjectDirectAgentSession,
  resolveProjectQuickSessionAgents
} from '@/lib/workspace/creation/project-direct-session-launch'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { getRepositoryIconSectionId } from '@/components/settings/repository/repository-settings-targets'
import { WslMoveProjectMenuItem } from '@/components/wsl-move/WslMoveProjectMenuItem'
import { WslMovedRepoUseHereMenuItem } from '@/components/wsl-move/WslMovedUseHereMenuItem'
import { ProjectContextMenuItem } from '@/components/project-context/ProjectContextPanel'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'
import type {
  Repo,
  WorktreeVisibilityDefaults
} from '../../../../../../shared/repository/repo-types'
import { isGitRepoKind } from '../../../../../../shared/repository/repo-kind'
import '../../../../../../shared/worktree/visibility/ownership'
import {
  effectiveExternalWorktreeVisibility,
  isLegacyRepoForExternalWorktreeVisibility
} from '../../../../../../shared/worktree/visibility/external-worktree-visibility'
import { REPO_HEADER_ACTION_BUTTON_CLASS } from './repo-header-action-button-class'
import { setProjectHidden } from '../../hidden-projects/set-project-hidden'
import { getRepoHeaderCreateState } from './repo-header-create-state'
import {
  handleRepoHeaderActionPointerDown,
  stopRepoHeaderKeyboardToggle,
  stopRepoHeaderMenuEvent
} from './header-event-guards'

function getWorktreeVisibilityMenuLabel(
  repo: Repo,
  visibilityDefaults?: WorktreeVisibilityDefaults,
  t: Translate = translate
): string {
  const visibility = effectiveExternalWorktreeVisibility(
    repo,
    isLegacyRepoForExternalWorktreeVisibility(repo),
    visibilityDefaults
  )
  return visibility === 'show'
    ? t(
        'auto.components.sidebar.repoHeaderProjectActions.hideNonTavroWorktrees',
        'Hide non-Tavro worktrees'
      )
    : t(
        'auto.components.sidebar.repoHeaderProjectActions.showHiddenWorktrees',
        'Show hidden worktrees'
      )
}

export type RepoHeaderProjectActions = {
  getWorktreeVisibilityDefaults: (repo: Repo) => WorktreeVisibilityDefaults | undefined
  onOpenRepoSettings: (projectId: string, sectionId?: string) => void
  onOpenWorktreeVisibility: (repo: Repo) => void
  onCreateGroupFromRepo: (repo: Repo) => void
  onMoveProjectToGroup: (repo: Repo, groupId: string) => void
  onRemoveProjectFromGroup: (repo: Repo) => void
  onRemoveProject: (repo: Repo) => void
  /** `pinHost`: the header's rows all sit on its repo's host, so that registration names the host. */
  onCreateForRepo: (repo: Repo, options: { pinHost: boolean }) => void
}

// Memoized: the sidebar re-renders every header row when the active workspace changes.
export const RepoHeaderProjectActionsMenu = React.memo(function RepoHeaderProjectActionsMenu({
  repo,
  hostRepos,
  label,
  projectGroups,
  actions
}: {
  repo: Repo
  /** A header spanning hosts: every copy it shows, which Hide hides together. */
  hostRepos?: ReadonlyMap<string, Repo>
  label: string
  projectGroups: readonly ProjectGroup[]
  actions: RepoHeaderProjectActions
}): React.JSX.Element {
  const t = useTranslate()
  // Memoized: subscribe so a language change still repaints its labels.
  useTranslation()
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className={REPO_HEADER_ACTION_BUTTON_CLASS}
              data-repo-header-action=""
              aria-label={t(
                'auto.components.sidebar.WorktreeList.609633a9e6',
                'Project actions for {{value0}}',
                { value0: label }
              )}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={stopRepoHeaderKeyboardToggle}
              onPointerDown={handleRepoHeaderActionPointerDown}
            >
              <Ellipsis className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {t('auto.components.sidebar.WorktreeList.2ef41bf9a7', 'Project actions')}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={6}
        // Why: Radix portals keep React bubbling through the project header; block menu events from arming row drag/collapse.
        onPointerDown={stopRepoHeaderMenuEvent}
        onMouseDown={stopRepoHeaderMenuEvent}
        onPointerUp={stopRepoHeaderMenuEvent}
        onMouseUp={stopRepoHeaderMenuEvent}
        onClick={stopRepoHeaderMenuEvent}
        onKeyDown={stopRepoHeaderMenuEvent}
      >
        <ProjectContextMenuItem repo={repo} hostRepos={hostRepos} />
        <DropdownMenuItem onSelect={() => actions.onOpenRepoSettings(repo.id)}>
          <SlidersHorizontal className="size-3.5" />
          {t('auto.components.sidebar.WorktreeList.2cdffbc728', 'Project Settings')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => actions.onOpenRepoSettings(repo.id, getRepositoryIconSectionId(repo.id))}
        >
          <Shapes className="size-3.5" />
          {t('auto.components.sidebar.WorktreeList.e82d3589a1', 'Change Project Icon')}
        </DropdownMenuItem>
        {isGitRepoKind(repo) ? (
          <DropdownMenuItem onSelect={() => actions.onOpenWorktreeVisibility(repo)}>
            <Eye className="size-3.5" />
            {getWorktreeVisibilityMenuLabel(repo, actions.getWorktreeVisibilityDefaults(repo), t)}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => actions.onCreateGroupFromRepo(repo)}>
          {/* Not FolderPlus: that now means "Add project" in the sidebar header above. */}
          <FolderTree className="size-3.5" />
          {t('auto.components.sidebar.WorktreeList.cbfd565f83', 'New group from project')}
        </DropdownMenuItem>
        {projectGroups.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FolderInput className="size-3.5" />
              {t('auto.components.sidebar.WorktreeList.4a08fb55f2', 'Move to group')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {projectGroups.map((group) => (
                <DropdownMenuItem
                  key={group.id}
                  disabled={repo.projectGroupId === group.id}
                  onSelect={() => actions.onMoveProjectToGroup(repo, group.id)}
                >
                  <span className="max-w-48 truncate">{group.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        {repo.projectGroupId ? (
          <DropdownMenuItem onSelect={() => actions.onRemoveProjectFromGroup(repo)}>
            <CircleX className="size-3.5" />
            {t('auto.components.sidebar.WorktreeList.64e55f7f01', 'Remove from group')}
          </DropdownMenuItem>
        ) : null}
        <WslMoveProjectMenuItem repo={repo} />
        <WslMovedRepoUseHereMenuItem repo={repo} />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() =>
            void setProjectHidden(hostRepos ? [...hostRepos.values()] : [repo], true, label)
          }
        >
          <EyeOff className="size-3.5" />
          {t('sidebar.hiddenProjects.hideFromSidebar', 'Hide from Sidebar')}
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => actions.onRemoveProject(repo)}>
          <Trash2 className="size-3.5" />
          {t('auto.components.sidebar.WorktreeList.c83968f87f', 'Remove Project')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
})

export const RepoHeaderCreateWorkspaceButton = React.memo(function RepoHeaderCreateWorkspaceButton({
  repo,
  label,
  pinHost = false,
  onCreateForRepo
}: {
  repo: Repo
  label: string
  pinHost?: boolean
  onCreateForRepo: RepoHeaderProjectActions['onCreateForRepo']
}): React.JSX.Element {
  const t = useTranslate()
  // Memoized: subscribe so a language change still repaints its labels.
  useTranslation()
  const detectedAgentIds = useAppStore((s) => s.detectedAgentIds)
  const disabledTuiAgents = useAppStore((s) => s.settings?.disabledTuiAgents)
  const defaultTuiAgent = useAppStore((s) => s.settings?.defaultTuiAgent)
  const isGitRepo = isGitRepoKind(repo)
  const launchWorkspace = React.useMemo<ProspectiveWorkspace>(
    () => ({
      kind: isGitRepo ? 'git-worktree' : 'folder',
      repoId: repo.id,
      executionHostId: getRepoExecutionHostId(repo)
    }),
    [isGitRepo, repo]
  )
  const detectedAgentSet = React.useMemo(
    () => (detectedAgentIds ? new Set(detectedAgentIds.filter(isTuiAgent)) : null),
    [detectedAgentIds]
  )
  const offeredAgentIds = useAgentsOfferedForLaunch(launchWorkspace, detectedAgentSet)
  const quickAgents = React.useMemo(
    () =>
      resolveProjectQuickSessionAgents(
        offeredAgentIds ? [...offeredAgentIds] : detectedAgentIds,
        disabledTuiAgents,
        defaultTuiAgent
      ),
    [offeredAgentIds, detectedAgentIds, disabledTuiAgents, defaultTuiAgent]
  )
  const sshGate = useRepoSshGate(repo)
  const createState = getRepoHeaderCreateState({ repo, label, sshGate }, t)
  const fallbackLabel = t('sidebar.nav.newSession', 'New session')
  if (!createState?.disabled) {
    return (
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className={REPO_HEADER_ACTION_BUTTON_CLASS}
                data-repo-header-action=""
                data-repo-header-create-menu=""
                aria-label={createState?.ariaLabel ?? fallbackLabel}
                onKeyDown={stopRepoHeaderKeyboardToggle}
                onPointerDown={handleRepoHeaderActionPointerDown}
                onClick={(event) => event.stopPropagation()}
              >
                <SquarePen className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {createState?.tooltip ?? fallbackLabel}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          side="bottom"
          className="w-52"
          onPointerDown={stopRepoHeaderMenuEvent}
          onMouseDown={stopRepoHeaderMenuEvent}
          onClick={stopRepoHeaderMenuEvent}
        >
          <DropdownMenuLabel className="px-2 py-1 text-2xs font-medium text-muted-foreground">
            {t('sidebar.quickActions.newMainSessionHeader', 'New session in main directory')}
          </DropdownMenuLabel>
          {quickAgents.map((agent) => (
            <DropdownMenuItem
              key={agent}
              data-repo-create-agent={agent}
              onSelect={() => launchProjectDirectAgentSession({ repo, agent, pinHost })}
            >
              <AgentTypeIcon agentType={agent} size={14} />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                {formatAgentTypeLabel(agent)}
              </span>
            </DropdownMenuItem>
          ))}
          {isGitRepo ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                data-repo-create-mode="new-independent-task"
                onSelect={() => onCreateForRepo(repo, { pinHost })}
              >
                <GitBranchPlus className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {t('sidebar.quickActions.newIsolatedWorktree', 'New isolated worktree...')}
                </span>
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className="inline-flex size-5 shrink-0 cursor-not-allowed"
          data-repo-header-action=""
          tabIndex={0}
          aria-label={createState.ariaLabel}
          onKeyDown={stopRepoHeaderKeyboardToggle}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={handleRepoHeaderActionPointerDown}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="pointer-events-none size-5 shrink-0 rounded-md text-muted-foreground transition-opacity opacity-60"
            aria-label={createState.ariaLabel}
            disabled
          >
            <SquarePen className="size-3.5" />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {createState.tooltip ?? fallbackLabel}
      </TooltipContent>
    </Tooltip>
  )
})
