import React from 'react'
import { Ellipsis, FilePlus, FolderPlus, ListCollapse, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { WorktreeOpenInMenuItems } from '@/components/sidebar/workspace-actions/open/WorktreeOpenInMenu'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'

type FileExplorerToolbarProps = {
  repoName: string
  worktreePath: string
  connectionId?: string | null
  runtimeEnvironmentId?: string | null
  ownerUnresolved?: boolean
  workspaceId?: string | null
  refresh: {
    isRefreshing: boolean
    showRefreshSpinner: boolean
    handleRefresh: () => void
  }
  canCreate: boolean
  onCreate: (type: 'file' | 'folder') => void
  canRefresh: boolean
  canCollapseAll: boolean
  onCollapseAll: () => void
  showGitIgnoredFilesToggle: boolean
  showGitIgnoredFiles: boolean
  onToggleGitIgnoredFiles: () => void
  showDotfiles: boolean
  onToggleDotfiles: () => void
  expandHiddenEntries: boolean
  onToggleExpandHiddenEntries: () => void
}

function formatOpenInAppLabel(appName: string): string {
  return translate(
    'auto.components.right.sidebar.FileExplorerToolbar.openInApp',
    'Open in {{app}}',
    {
      app: appName
    }
  )
}

export function FileExplorerToolbar({
  repoName,
  worktreePath,
  connectionId,
  runtimeEnvironmentId,
  ownerUnresolved,
  workspaceId,
  refresh,
  canCreate,
  onCreate,
  canRefresh,
  canCollapseAll,
  onCollapseAll,
  showGitIgnoredFilesToggle,
  showGitIgnoredFiles,
  onToggleGitIgnoredFiles,
  showDotfiles,
  onToggleDotfiles,
  expandHiddenEntries,
  onToggleExpandHiddenEntries
}: FileExplorerToolbarProps): React.JSX.Element {
  const t = useTranslate()
  const actions = [
    {
      label: t('auto.components.right.sidebar.FileExplorerBackgroundMenu.21fe46ed36', 'New File'),
      icon: <FilePlus />,
      enabled: canCreate,
      run: () => onCreate('file')
    },
    {
      label: t('auto.components.right.sidebar.FileExplorerBackgroundMenu.3b5e2dcb8d', 'New Folder'),
      icon: <FolderPlus />,
      enabled: canCreate,
      run: () => onCreate('folder')
    },
    {
      label: t('auto.components.right.sidebar.FileExplorerToolbar.6026b16950', 'Collapse All'),
      icon: <ListCollapse />,
      enabled: canCollapseAll,
      run: onCollapseAll
    },
    {
      label: t('auto.components.right.sidebar.FileExplorerToolbar.d95e30fe28', 'Refresh Explorer'),
      icon: refresh.showRefreshSpinner ? <Loader2 className="animate-spin" /> : <RefreshCw />,
      enabled: canRefresh && !refresh.isRefreshing,
      run: refresh.handleRefresh
    }
  ]
  return (
    <div className="flex min-h-10 shrink-0 items-center gap-0.5 border-b border-border pl-3.5 pr-2 [--icon-control-target:1.75rem] [--icon-control-glyph:0.875rem] [&_button>svg]:size-3.5">
      <span
        className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
        title={repoName}
      >
        {repoName}
      </span>
      {actions.map(({ label, icon, enabled, run }) => (
        <Tooltip key={label}>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-xs"
              className="size-7"
              aria-label={label}
              aria-disabled={!enabled}
              onClick={enabled ? run : undefined}
            >
              {icon}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {label}
          </TooltipContent>
        </Tooltip>
      ))}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-xs"
                className="size-7"
                aria-label={t(
                  'auto.components.right.sidebar.FileExplorerToolbar.31b4c3195d',
                  'More Explorer Actions'
                )}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {t(
              'auto.components.right.sidebar.FileExplorerToolbar.31b4c3195d',
              'More Explorer Actions'
            )}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="min-w-[12rem]">
          <DropdownMenuCheckboxItem checked={showDotfiles} onCheckedChange={onToggleDotfiles}>
            {t('auto.components.right.sidebar.FileExplorerToolbar.78f133232c', 'Show Dotfiles')}
          </DropdownMenuCheckboxItem>
          {showGitIgnoredFilesToggle ? (
            <DropdownMenuCheckboxItem
              checked={showGitIgnoredFiles}
              onCheckedChange={onToggleGitIgnoredFiles}
            >
              {t(
                'auto.components.right.sidebar.FileExplorerToolbar.d238264654',
                'Show Git Ignored Files'
              )}
            </DropdownMenuCheckboxItem>
          ) : null}
          <DropdownMenuCheckboxItem
            checked={expandHiddenEntries}
            onCheckedChange={onToggleExpandHiddenEntries}
          >
            {t('fileExplorer.root.expandHiddenEntries', 'Expand Hidden & Ignored Items')}
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <WorktreeOpenInMenuItems
            worktreePath={worktreePath}
            connectionId={connectionId}
            runtimeEnvironmentId={runtimeEnvironmentId}
            ownerUnresolved={ownerUnresolved}
            workspace={workspaceId ? { workspaceId } : null}
            formatLabel={formatOpenInAppLabel}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
