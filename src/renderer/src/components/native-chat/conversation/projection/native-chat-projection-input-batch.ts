import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionLatestTurn } from '../../../../../../shared/agent-session/agent-session-wire'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import {
  isCriticalNativeChatJournalUpdate,
  isCriticalNativeChatLatestTurnUpdate,
  isCriticalNativeChatUpdate
} from '../../../../../../shared/native-chat/transcript/streaming/native-chat-critical-update'
import { NativeChatUpdateBatcher } from '../../../../../../shared/native-chat/transcript/streaming/native-chat-update-batcher'

export type NativeChatProjectionInput = {
  messages: NativeChatMessage[]
  journalItems: readonly AgentJournalRenderItem[] | undefined
  journalSubmissions: readonly AgentJournalSubmission[] | undefined
  latestTurn: AgentSessionLatestTurn | null | undefined
}

export type UseNativeChatBatchedProjectionInputArgs = NativeChatProjectionInput & {
  sessionKey: string
  criticalSession?: boolean
}

function sameInput(left: NativeChatProjectionInput, right: NativeChatProjectionInput): boolean {
  return (
    left.messages === right.messages &&
    left.journalItems === right.journalItems &&
    left.journalSubmissions === right.journalSubmissions &&
    left.latestTurn === right.latestTurn
  )
}

/** Micro-batches projection inputs; critical confirmations/approvals/cancels/errors commit immediately. */
export function useNativeChatBatchedProjectionInput(
  args: UseNativeChatBatchedProjectionInputArgs
): NativeChatProjectionInput {
  const { messages, journalItems, journalSubmissions, latestTurn, sessionKey } = args
  const criticalSession = args.criticalSession === true
  const next = useMemo(
    () => ({ messages, journalItems, journalSubmissions, latestTurn }),
    [messages, journalItems, journalSubmissions, latestTurn]
  )
  const [snapshot, setSnapshot] = useState(() => ({ sessionKey, input: next }))
  const [batcher] = useState(
    () =>
      new NativeChatUpdateBatcher<NativeChatProjectionInput>({
        onFlush: (input, key) => setSnapshot({ sessionKey: key, input })
      })
  )
  const previous = snapshot.input
  const immediate =
    sessionKey !== snapshot.sessionKey ||
    criticalSession ||
    (previous.messages !== messages && isCriticalNativeChatUpdate(previous.messages, messages)) ||
    (previous.journalItems !== journalItems &&
      isCriticalNativeChatJournalUpdate(previous.journalItems, journalItems)) ||
    (previous.latestTurn !== latestTurn &&
      isCriticalNativeChatLatestTurnUpdate(previous.latestTurn, latestTurn))
  useLayoutEffect(() => {
    if (sessionKey === snapshot.sessionKey && sameInput(previous, next)) {
      batcher.cancel()
    } else {
      batcher.submit(sessionKey, next, immediate)
    }
  }, [batcher, sessionKey, snapshot.sessionKey, previous, next, immediate])
  useLayoutEffect(() => () => batcher.cancel(), [batcher])
  useEffect(() => {
    const flushOnBlur = (): void => {
      batcher.flush()
    }
    window.addEventListener('blur', flushOnBlur)
    return () => window.removeEventListener('blur', flushOnBlur)
  }, [batcher])
  return immediate ? next : previous
}
