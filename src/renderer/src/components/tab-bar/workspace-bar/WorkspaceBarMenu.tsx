import { useRef, useState } from 'react'
import { Ellipsis, FolderOpen, Keyboard, PanelsTopLeft, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { resolveReviewRepository } from '@/lib/source-control/review/review-owner'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { getWorktreeRowLocalPathOpenOwner } from '@/lib/workspace/ownership/worktree-row-open-in-owner'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { TOGGLE_FLOATING_TERMINAL_EVENT } from '../../floating-terminal/workspace/floating-workspace-open-intent'
import { useNativeChatQuickCommandsMenu } from '../../native-chat/pane/actions/use-native-chat-quick-commands-menu'
import { NativeChatWidthMenu } from '../../native-chat/appearance/NativeChatSettingsButton'
import { useWorkspaceBarActions } from './workspace-bar-pane-content'

/** Everything the compact top bar does besides switching tabs, each row named. */
export function WorkspaceBarMenu({
  worktreeId,
  groupId,
  onCloseGroup
}: {
  worktreeId: string
  groupId: string | null
  /** Only a split pane can be closed. */
  onCloseGroup?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const paneActions = useWorkspaceBarActions(groupId)
  const worktree = useWorktreeById(worktreeId)
  const localPath = useAppStore((s) => {
    if (!worktree?.path) {
      return null
    }
    const repo = resolveReviewRepository(s.repos, worktree)
    return getWorktreeRowLocalPathOpenOwner(s, worktree, repo?.connectionId) ===
      LOCAL_EXECUTION_HOST_ID
      ? worktree.path
      : null
  })
  const floatingEnabled = useAppStore((s) => s.settings?.floatingTerminalEnabled === true)
  const quickCommands = useNativeChatQuickCommandsMenu(
    groupId ? { worktreeId, groupId } : undefined,
    () => setOpen(false),
    (event) => {
      event.preventDefault()
      triggerRef.current?.focus()
    }
  )
  const label = t('workspaceBar.moreMenu', 'More')
  return (
    <>
      <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="titlebar"
            size="icon-sm"
            className="size-7"
            title={label}
            aria-label={label}
            data-workspace-bar-more=""
            data-contextual-tour-target={
              paneActions.length > 0 ? 'chat-pane-split-target' : undefined
            }
            onClick={(event) => event.stopPropagation()}
          >
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={6} className="w-56">
          {paneActions.map(({ id, label: actionLabel, Icon, disabled, run }) => (
            <DropdownMenuItem key={id} disabled={disabled} onSelect={run}>
              <Icon className="size-4" />
              {actionLabel}
            </DropdownMenuItem>
          ))}
          {paneActions.length > 0 ? (
            <>
              <NativeChatWidthMenu />
              <DropdownMenuSeparator />
            </>
          ) : null}
          {quickCommands.menu}
          {localPath ? (
            <DropdownMenuItem
              onSelect={() =>
                void window.api.shell
                  .openPath(localPath, LOCAL_EXECUTION_HOST_ID)
                  .catch((error: unknown) => toast.error(String(error)))
              }
            >
              <FolderOpen className="size-4" />
              {t('workspaceBar.folder', 'Open workspace folder')}
            </DropdownMenuItem>
          ) : null}
          {floatingEnabled ? (
            <DropdownMenuItem
              onSelect={() => window.dispatchEvent(new Event(TOGGLE_FLOATING_TERMINAL_EVENT))}
            >
              <PanelsTopLeft className="size-4" />
              {t('workspaceBar.floating', 'Floating workspace')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() => {
              const store = useAppStore.getState()
              store.openSettingsTarget({ pane: 'shortcuts', repoId: null })
              store.openSettingsPage()
            }}
          >
            <Keyboard className="size-4" />
            {t('workspaceBar.shortcuts', 'Keyboard shortcuts')}
          </DropdownMenuItem>
          {onCloseGroup ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onCloseGroup}>
                <X className="size-4" />
                {t('auto.components.tab.group.TabGroupPanel.closePaneColumn', 'Close split pane')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {quickCommands.dialog}
    </>
  )
}
