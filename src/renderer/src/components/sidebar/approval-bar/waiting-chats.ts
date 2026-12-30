import type { AppState } from '@/store/types'
import { getStructuredAgentSessionTabs } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { selectFocusedChatTab } from '@/lib/focused-chat-workers'
import {
  resolveStructuredAgentSessionOwner,
  structuredAgentSessionOwnerForTab
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { structuredSessionIdFromNotificationPane } from '../../../../../shared/agent-session/view/structured-session-notification-pane'
import { structuredChatDisplayName } from '../../../../../shared/agent-session/view/structured-chat-row-name'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

export type WaitingChat = {
  sessionId: string
  worktreeId: string
  hostId: ExecutionHostId
  agentType: string | undefined
  title: string
  since: number
}

const NO_CHATS: readonly WaitingChat[] = []
// Reused while nothing shown changed, so unrelated store writes don't re-render the bar.
let latest = NO_CHATS
const waitingByStatuses = new WeakMap<object, readonly AgentStatusEntry[]>()

// Status writes replace the map, so the scan runs once per status change, not per store change.
function waitingEntries(state: AppState): readonly AgentStatusEntry[] {
  const statuses = state.agentStatusByPaneKey
  let waiting = waitingByStatuses.get(statuses)
  if (!waiting) {
    waiting = [...statuses.values()].filter(
      (entry) => entry.state === 'blocked' || entry.state === 'waiting'
    )
    waitingByStatuses.set(statuses, waiting)
  }
  return waiting
}

/** Chats stopped on the user, longest wait first; the one on screen already shows its own card. */
export function selectWaitingChats(state: AppState): readonly WaitingChat[] {
  const entries = waitingEntries(state)
  if (entries.length === 0) {
    return NO_CHATS
  }
  const shown =
    state.activeView === 'terminal'
      ? selectFocusedChatTab(state, state.activeWorktreeId)?.entityId
      : null
  const chats = entries.flatMap((entry): WaitingChat[] => {
    const sessionId = structuredSessionIdFromNotificationPane(entry.paneKey)
    if (!sessionId || sessionId === shown) {
      return []
    }
    const tab = getStructuredAgentSessionTabs(state.unifiedTabsByWorktree).find(
      (item) => item.entityId === sessionId
    )
    const worktreeId = tab?.worktreeId ?? entry.worktreeId
    const hostId = tab
      ? structuredAgentSessionOwnerForTab(state, tab)
      : worktreeId
        ? resolveStructuredAgentSessionOwner(state, worktreeId)
        : null
    return worktreeId && hostId
      ? [
          {
            sessionId,
            worktreeId,
            hostId,
            agentType: entry.agentType,
            title: structuredChatDisplayName(tab?.customLabel, tab?.label, entry.prompt),
            since: entry.stateStartedAt
          }
        ]
      : []
  })
  const next = chats.toSorted((a, b) => a.since - b.since)
  if (!sameWaitingChats(latest, next)) {
    latest = next
  }
  return latest
}

function sameWaitingChats(a: readonly WaitingChat[], b: readonly WaitingChat[]): boolean {
  return (
    a.length === b.length &&
    a.every((chat, index) => {
      const other = b[index]!
      return (
        chat.sessionId === other.sessionId &&
        chat.worktreeId === other.worktreeId &&
        chat.hostId === other.hostId &&
        chat.title === other.title &&
        chat.since === other.since
      )
    })
  )
}
