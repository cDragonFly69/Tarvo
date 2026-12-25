import type { AppState } from '../../../store/types'
import { isBotChatTab } from '@/components/bots/bot-workspace'
import { structuredAgentSessionIdFromTabId } from '../../../../../shared/agent-session/view/structured-agent-session-tab-id'

const EDITOR_SESSION_CONTENT_TYPES = new Set([
  'editor',
  'diff',
  'conflict-review',
  'check-details',
  'git-graph'
])

const MOBILE_AGENT_SESSION_TAB_PREFIX = 'agent-session:'

function extractStructuredSessionId(tabId: string): string | null {
  const fromStructured = structuredAgentSessionIdFromTabId(tabId)
  if (fromStructured) {
    return fromStructured
  }
  if (tabId.startsWith(MOBILE_AGENT_SESSION_TAB_PREFIX)) {
    const id = tabId.slice(MOBILE_AGENT_SESSION_TAB_PREFIX.length)
    return id.length > 0 ? id : null
  }
  return null
}

export function closeMobileSessionTabInStore(
  store: Pick<AppState, 'unifiedTabsByWorktree' | 'openFiles' | 'closeFile' | 'closeUnifiedTab'>,
  worktreeId: string,
  tabId: string
): boolean {
  const workspaceTabs = store.unifiedTabsByWorktree[worktreeId] ?? []
  if (
    workspaceTabs.some((tab) => (tab.id === tabId || tab.entityId === tabId) && isBotChatTab(tab))
  ) {
    return false
  }
  const exactTab = workspaceTabs.find((tab) => tab.id === tabId)
  if (exactTab) {
    return store.closeUnifiedTab(exactTab.id) !== null
  }
  const structuredSessionId = extractStructuredSessionId(tabId)
  if (structuredSessionId) {
    const structuredTab = workspaceTabs.find(
      (tab) => tab.contentType === 'agent-session' && tab.entityId === structuredSessionId
    )
    if (structuredTab) {
      if (isBotChatTab(structuredTab)) {
        return false
      }
      return store.closeUnifiedTab(structuredTab.id) !== null
    }
  }
  const fileTabs = workspaceTabs.filter(
    (tab) => tab.entityId === tabId && EDITOR_SESSION_CONTENT_TYPES.has(tab.contentType)
  )
  if (fileTabs.length > 0) {
    let closed = false
    for (const tab of fileTabs) {
      if (store.closeUnifiedTab(tab.id) !== null) {
        closed = true
      }
    }
    return closed
  }

  const fallbackFile = store.openFiles.find(
    (file) => file.worktreeId === worktreeId && file.id === tabId
  )
  if (fallbackFile) {
    // Fallback openFiles tabs can outlive unified wrappers; mobile must close the source file too.
    store.closeFile(fallbackFile.id, { placementWorkspaceId: worktreeId })
    return true
  }

  return false
}
