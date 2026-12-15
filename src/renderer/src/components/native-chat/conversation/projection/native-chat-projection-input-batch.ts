import { useEffect, useRef, useState } from 'react'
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

type BatchState = {
  lastRaw: NativeChatProjectionInput
  committed: NativeChatProjectionInput
  sessionKey: string
  mounted: boolean
  shouldCancelBatch: boolean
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
  const [, setVersion] = useState(0)
  const stateRef = useRef<BatchState | null>(null)
  const batcherRef = useRef<NativeChatUpdateBatcher<NativeChatProjectionInput> | null>(null)

  if (stateRef.current === null) {
    const initial: NativeChatProjectionInput = {
      messages,
      journalItems,
      journalSubmissions,
      latestTurn
    }
    stateRef.current = {
      lastRaw: initial,
      committed: initial,
      sessionKey,
      mounted: true,
      shouldCancelBatch: false
    }
  }
  if (batcherRef.current === null) {
    batcherRef.current = new NativeChatUpdateBatcher<NativeChatProjectionInput>({
      onFlush: (_value, key) => {
        const state = stateRef.current
        if (!state || !state.mounted || state.sessionKey !== key) {
          return
        }
        if (state.committed === state.lastRaw) {
          return
        }
        state.committed = state.lastRaw
        setVersion((version) => version + 1)
      }
    })
  }

  const state = stateRef.current
  const next: NativeChatProjectionInput = {
    messages,
    journalItems,
    journalSubmissions,
    latestTurn
  }
  if (state.sessionKey !== sessionKey) {
    state.shouldCancelBatch = true
    state.sessionKey = sessionKey
    state.lastRaw = next
    state.committed = next
  } else if (!sameInput(state.lastRaw, next)) {
    const previous = state.lastRaw
    state.lastRaw = next
    const urgent =
      criticalSession ||
      (previous.messages !== messages && isCriticalNativeChatUpdate(previous.messages, messages)) ||
      (previous.journalItems !== journalItems &&
        isCriticalNativeChatJournalUpdate(previous.journalItems, journalItems)) ||
      (previous.latestTurn !== latestTurn &&
        isCriticalNativeChatLatestTurnUpdate(previous.latestTurn, latestTurn))
    if (urgent) {
      state.shouldCancelBatch = true
      state.committed = next
    }
  } else if (criticalSession && state.committed !== state.lastRaw) {
    state.shouldCancelBatch = true
    state.committed = state.lastRaw
  }

  useEffect(() => {
    const current = stateRef.current
    if (!current || !current.mounted) {
      return
    }
    if (current.shouldCancelBatch) {
      current.shouldCancelBatch = false
      batcherRef.current?.cancel()
    }
    if (current.sessionKey !== sessionKey || current.committed === current.lastRaw) {
      return
    }
    batcherRef.current?.submit(sessionKey, current.lastRaw)
  }, [messages, journalItems, journalSubmissions, latestTurn, sessionKey, criticalSession])

  useEffect(() => {
    const current = stateRef.current
    if (current) {
      current.mounted = true
    }
    return () => {
      if (current) {
        current.mounted = false
      }
      batcherRef.current?.cancel()
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const flushOnBlur = (): void => {
      batcherRef.current?.flush()
    }
    window.addEventListener('blur', flushOnBlur)
    return () => window.removeEventListener('blur', flushOnBlur)
  }, [])

  return state.committed
}
