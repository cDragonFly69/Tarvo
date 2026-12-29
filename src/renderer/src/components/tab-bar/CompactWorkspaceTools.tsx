import { CircleHelp, Folder } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { resolveReviewRepository } from '@/lib/source-control/review/review-owner'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { getWorktreeRowLocalPathOpenOwner } from '@/lib/workspace/ownership/worktree-row-open-in-owner'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { Button } from '../ui/button'

export function CompactWorkspaceTools({
  worktreeId,
  split
}: {
  worktreeId: string
  split: boolean
}) {
  const t = useTranslate()
  const worktree = useWorktreeById(worktreeId)
  const path = useAppStore((s) => {
    if (!worktree?.path) {
      return null
    }
    const repo = resolveReviewRepository(s.repos, worktree)
    return getWorktreeRowLocalPathOpenOwner(s, worktree, repo?.connectionId) ===
      LOCAL_EXECUTION_HOST_ID
      ? worktree.path
      : null
  })
  const folder = t('workspaceBar.folder', 'Open workspace folder')
  const shortcuts = t('workspaceBar.shortcuts', 'Keyboard shortcuts')
  return (
    <>
      {path && (
        <Button
          variant="titlebar"
          size="icon-sm"
          className="size-7 @max-[280px]/tab-strip:hidden"
          title={folder}
          aria-label={folder}
          onClick={() =>
            void window.api.shell
              .openPath(path, LOCAL_EXECUTION_HOST_ID)
              .catch((error: unknown) => toast.error(String(error)))
          }
        >
          <Folder className="size-4" />
        </Button>
      )}
      {!split && (
        <Button
          variant="titlebar"
          size="icon-sm"
          className="size-7 @max-[225px]/tab-strip:hidden"
          title={shortcuts}
          aria-label={shortcuts}
          onClick={() => {
            const store = useAppStore.getState()
            store.openSettingsTarget({ pane: 'shortcuts', repoId: null })
            store.openSettingsPage()
          }}
        >
          <CircleHelp className="size-4" />
        </Button>
      )}
    </>
  )
}
