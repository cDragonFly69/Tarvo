import React from 'react'
import { Folder, FolderGit2, FolderOpen } from 'lucide-react'
import { getProjectGroupExecutionHostIdForRows } from '../../../../../../shared/sidebar-list/hosts/host-filtering'
import { relativePathInsideRoot } from '../../../../../../shared/file-access/cross-platform-path'
import {
  getRepoExecutionHostIdOrDefault,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { isGitRepoKind } from '../../../../../../shared/repository/repo-kind'
import { cn } from '@/lib/class-names'
import type { FolderWorkspacePathStatus } from '../../../../../../shared/folder-workspaces/folder-workspace-path-status'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import { basename } from '@/lib/path'
import type { ProjectHeaderHostContext } from './project-header-host-context'
import type { getSidebarHeaderVisual } from './header-visuals'
import { ProjectHeaderHostLabel } from './ProjectHeaderHostLabel'
import { RepoMark } from '@/components/repo/RepoMark'
import { RepoForkIndicator } from '@/components/repo/repo-fork-indicator'
import { FolderPathStatusIndicator } from './FolderPathStatusIndicator'
import { CollapsedProjectStatus } from './CollapsedProjectStatus'
import { RepoScanUnavailableIndicator } from './RepoScanUnavailableIndicator'

type HeaderVisual = ReturnType<typeof getSidebarHeaderVisual>

type ProjectLinearIconKind = 'git' | 'folder' | 'workspace'

function ProjectLinearIcon({
  kind,
  expanded = false
}: {
  kind: ProjectLinearIconKind
  expanded?: boolean
}): React.JSX.Element {
  const Icon = expanded ? FolderOpen : kind === 'git' ? FolderGit2 : Folder

  return (
    <span
      aria-hidden
      data-project-folder-emblem={expanded ? 'open' : kind === 'git' ? 'git-closed' : 'closed'}
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center transition-colors group-hover/project-header:text-foreground/80',
        expanded ? 'text-foreground/75' : 'text-muted-foreground/85'
      )}
    >
      <Icon className="size-4" strokeWidth={1.65} />
    </span>
  )
}

function RepoHeaderFolder({
  repo,
  expanded
}: {
  repo: Repo
  expanded?: boolean
}): React.JSX.Element {
  const icon = repo.repoIcon
  // Letters are only a fallback mark; a folder reads better than a made-up monogram here.
  if (icon && icon.type !== 'letters' && !(icon.type === 'lucide' && icon.name === 'Folder')) {
    return <RepoMark repo={repo} />
  }
  return <ProjectLinearIcon kind={isGitRepoKind(repo) ? 'git' : 'folder'} expanded={expanded} />
}

export function getProjectHeaderFolderName(path: string | undefined, fallback: string): string {
  return path ? basename(path) || fallback : fallback
}

export function getNestedRepositoryParentFolderName(
  repo: Repo | undefined,
  projectGroups: readonly ProjectGroup[],
  defaultHostId: ExecutionHostId
): string | undefined {
  if (!repo?.projectGroupId || !isGitRepoKind(repo)) {
    return undefined
  }
  const group = projectGroups.find(
    (candidate) =>
      candidate.id === repo.projectGroupId &&
      getProjectGroupExecutionHostIdForRows(candidate, defaultHostId) ===
        getRepoExecutionHostIdOrDefault(repo, defaultHostId)
  )
  if (!group?.parentPath || !relativePathInsideRoot(group.parentPath, repo.path)) {
    return undefined
  }
  return basename(group.parentPath) || group.name
}

export function ProjectHeaderIdentity({
  row,
  label,
  path,
  expanded,
  headerVisual,
  hostContext,
  folderBackedProjectGroup = false,
  nestedRepositoryParentFolderName,
  folderPathStatus,
  isRepoHeader,
  unreadCount = 0
}: {
  row: GroupHeaderRow
  label: string
  path?: string
  expanded?: boolean
  headerVisual: HeaderVisual
  hostContext?: ProjectHeaderHostContext
  folderBackedProjectGroup?: boolean
  nestedRepositoryParentFolderName?: string
  folderPathStatus: FolderWorkspacePathStatus | null
  isRepoHeader: boolean
  unreadCount?: number
}): React.JSX.Element {
  const repo = row.repo
  return (
    <div
      className={cn(
        'relative flex min-w-0 flex-1 items-center gap-1.5 self-stretch',
        nestedRepositoryParentFolderName && 'pl-3'
      )}
    >
      {nestedRepositoryParentFolderName && (
        <span
          aria-hidden
          data-project-header-tree-connector
          className="pointer-events-none absolute -left-0.5 top-0 h-1/2 w-2 rounded-bl-[5px] border-b border-l border-worktree-sidebar-foreground/22"
        />
      )}
      {repo ? (
        <RepoHeaderFolder repo={repo} expanded={expanded} />
      ) : folderBackedProjectGroup ? (
        <ProjectLinearIcon kind="workspace" expanded={expanded} />
      ) : (
        <span
          className={`flex size-4 shrink-0 items-center justify-center ${headerVisual.tone}`}
          aria-hidden
        >
          <headerVisual.icon className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1" title={path}>
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="min-w-0 truncate text-sm font-semibold leading-5">{label}</div>
          {unreadCount > 0 ? (
            <span
              data-project-unread-count=""
              className="inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-sky-500/15 px-1.5 text-[11px] leading-4 font-semibold tabular-nums text-sky-600 dark:text-sky-400"
            >
              {unreadCount}
            </span>
          ) : null}
        </div>
      </div>
      {hostContext ? <ProjectHeaderHostLabel context={hostContext} /> : null}
      <RepoForkIndicator upstream={row.repo?.upstream} />
      <FolderPathStatusIndicator status={folderPathStatus} />
      {isRepoHeader && repo ? <RepoScanUnavailableIndicator repo={repo} /> : null}
      {isRepoHeader && repo && expanded === false ? (
        <CollapsedProjectStatus repoId={repo.id} />
      ) : null}
    </div>
  )
}
