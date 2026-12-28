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
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import { useChatProgramFacts } from '@/lib/agent-session/launch/inventory/host-chat-program-acquisition'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent
} from '@/components/ui/context-menu'
import {
  launchProjectDirectAgentSession,
  projectSessionChoices
} from '@/lib/workspace/creation/project-direct-session-launch'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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

type ProjectCreateProps = {
  repo: Repo
  label: string
  pinHost?: boolean
  onCreateForRepo: RepoHeaderProjectActions['onCreateForRepo']
}

export function ProjectAdvancedSessionItems({
  repo,
  pinHost = false,
  onCreateForRepo,
  context = false
}: Omit<ProjectCreateProps, 'label'> & { context?: boolean }) {
  const t = useTranslate()
  const Item = context ? ContextMenuItem : DropdownMenuItem
  const Sub = context ? ContextMenuSub : DropdownMenuSub
  const Trigger = context ? ContextMenuSubTrigger : DropdownMenuSubTrigger
  const Content = context ? ContextMenuSubContent : DropdownMenuSubContent
  const { agents } = projectSessionChoices(repo)
  return (
    <>
      <Sub>
        <Trigger data-repo-create-tools="">
          <SquarePen />
          {t('sidebar.quickActions.chooseTool', 'Start with a specific tool')}
        </Trigger>
        <Content className="w-52">
          {agents.map((agent) => (
            <Item
              key={agent}
              data-repo-create-agent={agent}
              onSelect={() => launchProjectDirectAgentSession({ repo, agent, pinHost })}
            >
              <AgentTypeIcon agentType={agent} size={14} />
              {formatAgentTypeLabel(agent)}
            </Item>
          ))}
        </Content>
      </Sub>
      {isGitRepoKind(repo) ? (
        <Item
          data-repo-create-mode="new-independent-task"
          onSelect={() => onCreateForRepo(repo, { pinHost })}
        >
          <GitBranchPlus />
          {t('sidebar.quickActions.newIsolatedWorktree', 'New isolated worktree...')}
        </Item>
      ) : null}
    </>
  )
}

// Memoized: the sidebar re-renders every header row when the active workspace changes.
export const RepoHeaderProjectActionsMenu = React.memo(function RepoHeaderProjectActionsMenu({
  repo,
  hostRepos,
  pinHost,
  label,
  projectGroups,
  actions
}: {
  repo: Repo
  /** A header spanning hosts: every copy it shows, which Hide hides together. */
  hostRepos?: ReadonlyMap<string, Repo>
  pinHost: boolean
  label: string
  projectGroups: readonly ProjectGroup[]
  actions: RepoHeaderProjectActions
}): React.JSX.Element {
  const t = useTranslate()
  // Memoized: subscribe so a language change still repaints its labels.
  useTranslation()
  const sshGate = useRepoSshGate(repo)
  const createState = getRepoHeaderCreateState({ repo, label, sshGate }, t)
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
        {!createState.disabled && (
          <>
            <ProjectAdvancedSessionItems
              repo={repo}
              pinHost={pinHost}
              onCreateForRepo={actions.onCreateForRepo}
            />
            <DropdownMenuSeparator />
          </>
        )}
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
}: ProjectCreateProps): React.JSX.Element {
  const t = useTranslate()
  useTranslation()
  useChatProgramFacts({
    kind: isGitRepoKind(repo) ? 'git-worktree' : 'folder',
    repoId: repo.id,
    executionHostId: getRepoExecutionHostId(repo)
  })
  const sshGate = useRepoSshGate(repo)
  const createState = getRepoHeaderCreateState({ repo, label, sshGate }, t)
  if (!createState.disabled) {
    return (
      <ContextMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <ContextMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className={REPO_HEADER_ACTION_BUTTON_CLASS}
                data-repo-header-action=""
                data-repo-header-create-menu=""
                aria-label={createState.ariaLabel}
                onKeyDown={stopRepoHeaderKeyboardToggle}
                onPointerDown={handleRepoHeaderActionPointerDown}
                onContextMenu={stopRepoHeaderMenuEvent}
                onClick={(event) => {
                  event.stopPropagation()
                  launchProjectDirectAgentSession({ repo, pinHost })
                }}
              >
                <SquarePen className="size-3.5" />
              </Button>
            </ContextMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {createState.tooltip}
          </TooltipContent>
        </Tooltip>
        <ContextMenuContent
          onPointerDown={stopRepoHeaderMenuEvent}
          onMouseDown={stopRepoHeaderMenuEvent}
          onClick={stopRepoHeaderMenuEvent}
          onKeyDown={stopRepoHeaderMenuEvent}
        >
          <ProjectAdvancedSessionItems
            context
            repo={repo}
            pinHost={pinHost}
            onCreateForRepo={onCreateForRepo}
          />
        </ContextMenuContent>
      </ContextMenu>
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
        {createState.tooltip}
      </TooltipContent>
    </Tooltip>
  )
})
