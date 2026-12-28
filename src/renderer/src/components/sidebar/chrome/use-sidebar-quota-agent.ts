import { useAppStore } from '@/store/index'
import { selectActiveTabForWorktree } from '@/store/slices/tabs/active-tab-selection'
import { getActiveSidebarWorkspaceId } from '../../../../../shared/workspace/identity/workspace-scope'
import { useBotForWorkspace, useBotGroupForWorkspace } from '@/components/bots/bot-workspace'
import { selectTabBarAgentProjections } from '@/components/tab-bar/model/tab-agent-types-by-tab-id'
import { resolveNativeChatTabAgentEvidence } from '@/components/tab-bar/session-actions/native-chat-tab-agent-evidence'
import { isBotGroupMemberSession } from '../../../../../shared/bots/bot-group'

export function useSidebarQuotaAgent(
  sessionId: string | null,
  sessionAgent: string | null
): string | null {
  const workspace = useAppStore((s) =>
    s.activeView === 'terminal' && !s.activePendingCreationId
      ? getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
      : null
  )
  const tab = useAppStore((s) => {
    if (!workspace) {
      return null
    }
    if (s.groupsByWorktree[workspace]?.length) {
      return selectActiveTabForWorktree(s, workspace)
    }
    return s.unifiedTabsByWorktree[workspace]?.find((item) => item.id === s.activeTabId) ?? null
  })
  const bot = useBotForWorkspace(workspace, tab?.executionHostId)
  const group = useBotGroupForWorkspace(workspace)
  const terminalAgent = useAppStore((state) => {
    if (!workspace || bot || group) {
      return null
    }
    const legacyTerminal =
      !tab && !state.groupsByWorktree[workspace]?.length && state.activeTabType === 'terminal'
    const id =
      tab?.contentType === 'terminal' ? tab.entityId : legacyTerminal ? state.activeTabId : null
    if (!id) {
      return null
    }
    const { tabAgentTypesByTabId, nativeChatTabWideFallbackUnsafeTabsById } =
      selectTabBarAgentProjections(state)
    const live = tabAgentTypesByTabId[id]
    if (live && live !== 'unknown') {
      return live
    }
    if (nativeChatTabWideFallbackUnsafeTabsById[id]) {
      return null
    }
    const terminal = state.tabsByWorktree[workspace]?.find((item) => item.id === id)
    return terminal
      ? (terminal.launchAgent ?? resolveNativeChatTabAgentEvidence(terminal, tab ?? undefined))
      : null
  })
  if (bot || group) {
    return null
  }
  if (tab?.contentType === 'agent-session' && !isBotGroupMemberSession(tab.entityId)) {
    return tab.agentSessionAgent ?? (tab.entityId === sessionId ? sessionAgent : null)
  }
  return terminalAgent
}
