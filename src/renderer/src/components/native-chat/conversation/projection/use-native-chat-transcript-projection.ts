import { useMemo } from 'react'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { NativeChatSubagentRow } from '../../../../../../shared/native-chat/transcript/native-chat-transcript-projection'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { AgentSessionLatestTurn } from '../../../../../../shared/agent-session/agent-session-wire'
import { createNativeChatMessageListProjection } from './native-chat-message-list-projection'
import { createNativeChatConversationProjection } from './native-chat-conversation-projection'
import { useNativeChatBatchedProjectionInput } from './native-chat-projection-input-batch'
import { isCriticalNativeChatTranscriptLifecycle } from '../../../../../../shared/native-chat/transcript/streaming/native-chat-critical-update'
import type { NativeChatLiveSession } from '../../session/terminal/read/native-chat-live-session-contract'
import {
  noteStreamedTextDerivation,
  rowsBesideStreamedText
} from '../../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'

/** Separate conversation/subagent rows, using journal turn placement when available. */
export function useNativeChatTranscriptProjection(
  session: NativeChatLiveSession,
  journalItems: readonly AgentJournalRenderItem[] | undefined,
  journalSubmissions: readonly AgentJournalSubmission[] | undefined,
  latestTurn?: AgentSessionLatestTurn | null
): {
  messages: NativeChatMessage[]
  subagentRows: ReadonlyMap<string, readonly NativeChatSubagentRow[]>
} {
  const projectMessages = useMemo(
    () => createNativeChatMessageListProjection(),
    // Rebound sessions must release the previous transcript's cached rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.agent, session.sessionId]
  )
  const batched = useNativeChatBatchedProjectionInput({
    messages: session.messages,
    journalItems,
    journalSubmissions,
    latestTurn,
    sessionKey: `${session.agent}:${session.sessionId ?? ''}:${session.transcriptIdentity ?? ''}`,
    criticalSession:
      session.status === 'error' ||
      session.hookAwaitingInput === true ||
      isCriticalNativeChatTranscriptLifecycle(session.transcriptLifecycle)
  })
  const projection = useMemo(() => {
    const projected = projectMessages(
      batched.messages,
      batched.journalItems
        ? {
            items: batched.journalItems,
            submissions: batched.journalSubmissions ?? [],
            latestTurn: batched.latestTurn
          }
        : null
    )
    // Each stage keeps the link across a reply's text-only revisions, so turn structure holds.
    const structure = [
      batched.journalItems && rowsBesideStreamedText(batched.journalItems),
      batched.journalSubmissions,
      batched.latestTurn
    ]
    noteStreamedTextDerivation(projectMessages, batched.messages, structure, projected.conversation)
    return projected
  }, [
    batched.journalItems,
    batched.journalSubmissions,
    batched.latestTurn,
    projectMessages,
    batched.messages
  ])
  const projectConversation = useMemo(
    () => createNativeChatConversationProjection(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.agent, session.sessionId]
  )
  const hideGoals = batched.journalItems !== undefined
  const messages = useMemo(
    () =>
      noteStreamedTextDerivation(
        projectConversation,
        projection.conversation,
        [hideGoals],
        projectConversation(projection.conversation, hideGoals)
      ),
    [hideGoals, projectConversation, projection.conversation]
  )
  return { messages, subagentRows: projection.subagentRows }
}
