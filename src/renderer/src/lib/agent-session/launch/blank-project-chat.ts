import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  activateStructuredAgentSessionTab,
  findStructuredAgentSessionTab
} from '@/lib/agent-session/structured-agent-session-tab-activation'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store/index'

type ChatPlace = { worktreeId: string; executionHostId: ExecutionHostId }

const placeKey = (place: ChatPlace): string => `${place.executionHostId}\0${place.worktreeId}`

/** The unsent chat New chat last opened in each workspace, so asking again returns to it. */
const blankChats = new Map<string, string>()

export function rememberBlankProjectChat(place: ChatPlace, tabId: string | null): void {
  const tab = tabId ? useAppStore.getState().getTab(tabId) : null
  if (tab?.contentType === 'agent-session') {
    blankChats.set(placeKey(place), tab.entityId)
  }
}

export function forgetBlankProjectChat(sessionId: string): void {
  for (const [key, blank] of blankChats) {
    if (blank === sessionId) {
      blankChats.delete(key)
    }
  }
}

export function reopenBlankProjectChat(place: ChatPlace): boolean {
  const sessionId = blankChats.get(placeKey(place))
  const target = structuredAgentSessionTargetForHost(place.executionHostId) ?? undefined
  const tab = sessionId
    ? findStructuredAgentSessionTab(useAppStore.getState().unifiedTabsByWorktree, {
        workspaceId: place.worktreeId,
        sessionId,
        ...(target ? { target } : {})
      })
    : null
  if (!tab) {
    blankChats.delete(placeKey(place))
    return false
  }
  return activateStructuredAgentSessionTab({
    worktreeId: place.worktreeId,
    tabId: tab.id,
    ...(target ? { target } : {})
  })
}
