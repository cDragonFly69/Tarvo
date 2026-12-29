import { useAppStore } from '@/store'
import { getStructuredAgentSessionTabsByPaneKey } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { structuredAgentSessionAddressTabId } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import { isExecutionHostForWorktree } from '@/lib/workspace/ownership/qualified-worktree-execution-owner'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { showWorkspaceListChangedToast } from '../../worktree-list/listing/stale-workspace-list-toast'

export function closeWorktreeAgentTab(worktree: Worktree, tabId: string, paneKey: string): void {
  const state = useAppStore.getState()
  const current = state.getKnownWorktreeById(worktree.id, worktree.hostId)
  const tabs = state.unifiedTabsByWorktree[worktree.id]
  const chat = getStructuredAgentSessionTabsByPaneKey(tabs).get(paneKey)
  const tab =
    chat ?? tabs?.find((item) => item.contentType === 'terminal' && item.entityId === tabId)
  const owner = chat ? structuredAgentSessionOwnerForTab(state, chat) : tab?.executionHostId
  if (
    !current ||
    current.instanceId !== worktree.instanceId ||
    !tab ||
    tab.worktreeId !== worktree.id ||
    (chat &&
      tabId !== chat.id &&
      tabId !== structuredAgentSessionAddressTabId(chat.id, chat.entityId)) ||
    (worktree.hostId &&
      owner &&
      !isExecutionHostForWorktree(state, worktree.id, worktree.hostId, owner))
  ) {
    showWorkspaceListChangedToast()
    return
  }
  dispatchWorkspaceTabCommand({
    type: 'close',
    target: { kind: 'tab', worktreeId: worktree.id, tabId: tab.id }
  })
}
