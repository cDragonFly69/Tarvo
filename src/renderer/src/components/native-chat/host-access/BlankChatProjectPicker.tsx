import { Check, ChevronDown, Folder } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { RepoMark } from '@/components/repo/RepoMark'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { launchProjectDirectAgentSession } from '@/lib/workspace/creation/project-direct-session-launch'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import { useAppStore } from '@/store'
import { getNewWorkspaceDialogEligibleRepos } from '../../../../../shared/new-workspace/new-workspace-dialog-repo'
import { isRepoHidden } from '../../../../../shared/project/catalog/hidden-projects'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import { moveNativeChatComposerDraft } from '../drafts/native-chat-composer-draft-move'
import { structuredAgentSessionDraftScopeKey } from '../drafts/native-chat-draft-scope'

/** Starts the unsent chat over in another project, taking the words already typed along. */
function moveBlankChat(fromTabId: string, repo: Repo): void {
  launchProjectDirectAgentSession({
    repo,
    onChatOpened: (tabId) => {
      const { getTab } = useAppStore.getState()
      const from = getTab(fromTabId)
      const to = getTab(tabId)
      if (from?.contentType !== 'agent-session' || to?.contentType !== 'agent-session') {
        return
      }
      moveNativeChatComposerDraft(
        structuredAgentSessionDraftScopeKey(from.entityId),
        structuredAgentSessionDraftScopeKey(to.entityId)
      )
      dispatchWorkspaceTabCommand({
        type: 'close',
        target: { kind: 'tab', worktreeId: from.worktreeId, tabId: from.id }
      })
    }
  })
}

/** Which project an unsent chat works in, changeable until its first message. */
export function BlankChatProjectPicker({
  tabId,
  projectName
}: {
  tabId: string
  projectName: string
}): React.JSX.Element {
  const t = useTranslate()
  const repos = useAppStore(
    useShallow((state) =>
      getNewWorkspaceDialogEligibleRepos(state.repos).filter((repo) => !isRepoHidden(repo))
    )
  )
  const currentRepoId = useAppStore((state) => {
    const tab = state.getTab(tabId)
    return tab ? selectKnownWorktreeById(state, tab.worktreeId)?.repoId : undefined
  })
  const current = repos.find((repo) => repo.id === currentRepoId)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-blank-chat-project=""
          title={t('components.native-chat.state.empty.chooseProject', 'Choose a project')}
          className="-mx-1 flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 font-sans text-xs text-chat-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {current?.repoIcon ? (
            <RepoMark repo={current} />
          ) : (
            <Folder aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          <span className="truncate">{current?.displayName ?? projectName}</span>
          <ChevronDown aria-hidden="true" className="size-3 shrink-0 text-chat-foreground-faint" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-56">
        {repos.map((repo) => (
          <DropdownMenuItem
            key={`${repo.executionHostId ?? ''}:${repo.id}`}
            onSelect={() => {
              if (repo !== current) {
                moveBlankChat(tabId, repo)
              }
            }}
          >
            {repo.repoIcon ? <RepoMark repo={repo} /> : <Folder />}
            <span className="min-w-0 flex-1 truncate">{repo.displayName}</span>
            {repo === current ? <Check className="size-3.5" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
