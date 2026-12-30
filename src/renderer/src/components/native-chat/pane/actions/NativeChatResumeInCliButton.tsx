import { useMemo } from 'react'
import { SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { useTranslate } from '@/i18n/use-translate'
import { AI_VAULT_AGENTS } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import {
  runNativeChatCliFork,
  useNativeChatCliForkPending
} from '../../../tab-bar/session-actions/native-chat-cli-fork-run'
import {
  resolveTabSessionHistorySubject,
  resolveNativeChatCliForkIdentity,
  type NativeChatCliForkIdentity,
  type NativeChatTabSession
} from '../../../tab-bar/session-actions/tab-session-history-switch'

function createExecutionHostSelector(
  tabId: string,
  worktreeId: string,
  sessionId: string,
  agent: NativeChatTabSession['agent']
) {
  let worktrees: AppState['worktreesByRepo'] | undefined
  let folders: AppState['folderWorkspaces'] | undefined
  let groups: AppState['projectGroups'] | undefined
  let repos: AppState['repos'] | undefined
  let scope: NativeChatCliForkIdentity['executionHostScope'] | null = null
  return (state: AppState) => {
    const nextWorktrees = selectWorktreesByRepo(state)
    const nextFolders = selectFolderWorkspaces(state)
    if (
      worktrees !== nextWorktrees ||
      folders !== nextFolders ||
      groups !== state.projectGroups ||
      repos !== state.repos
    ) {
      scope =
        resolveNativeChatCliForkIdentity(state, {
          tab: { id: tabId, worktreeId },
          nativeChat: { sessionId, agent }
        })?.executionHostScope ?? null
      worktrees = nextWorktrees
      folders = nextFolders
      groups = state.projectGroups
      repos = state.repos
    }
    return scope
  }
}

type ResumeInCliChat = { tabId: string; worktreeId: string; nativeChat: NativeChatTabSession }

/** Null while the chat can't continue in a terminal. */
export function useNativeChatResumeInCli({ tabId, worktreeId, nativeChat }: ResumeInCliChat) {
  const t = useTranslate()
  const tab = { id: tabId, worktreeId }
  const { sessionId, agent: nativeAgent } = nativeChat
  const selectExecutionHost = useMemo(
    () => createExecutionHostSelector(tabId, worktreeId, sessionId, nativeAgent),
    [tabId, worktreeId, sessionId, nativeAgent]
  )
  const executionHostScope = useAppStore(selectExecutionHost)
  const pending = useNativeChatCliForkPending(
    executionHostScope ? { executionHostScope, sessionId: nativeChat.sessionId } : null
  )
  const agent = AI_VAULT_AGENTS.find((candidate) => candidate === nativeChat.agent)
  if (!executionHostScope || !agent) {
    return null
  }
  return {
    id: 'resume-in-cli',
    label: t(
      'components.tab.bar.SortableTabContextMenu.switchToTerminalView',
      'Continue in terminal'
    ),
    Icon: SquareTerminal,
    disabled: pending,
    run: (): void => {
      const subject = resolveTabSessionHistorySubject(useAppStore.getState(), { tab, nativeChat })
      if (subject?.kind === 'chat') {
        void runNativeChatCliFork({ subject, tab, agent })
      }
    }
  }
}

export function NativeChatResumeInCliButton(chat: ResumeInCliChat): React.JSX.Element | null {
  const resume = useNativeChatResumeInCli(chat)
  if (!resume) {
    return null
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="chat-tool-inset"
          size="icon-sm"
          aria-label={resume.label}
          disabled={resume.disabled}
          aria-busy={resume.disabled || undefined}
          onClick={(event) => {
            event.stopPropagation()
            resume.run()
          }}
        >
          <SquareTerminal className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {resume.label}
      </TooltipContent>
    </Tooltip>
  )
}
