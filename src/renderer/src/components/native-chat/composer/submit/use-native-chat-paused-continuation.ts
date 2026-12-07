import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  latestNativeChatPausedTurn,
  nativeChatPausedContinueText
} from '../../../../../../shared/native-chat/transcript/continuation/native-chat-paused-turn'
import { rowsBesideStreamedText } from '../../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { agentJournalSubmissionProvenUnwritten } from '../../../../../../shared/agent-session/requests/agent-session-queued-submission'
import { structuredAgentSessionSendOut } from '../../session/structured/delivery/structured-agent-session-pending-sends'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import type { NativeChatComposerResume } from '../native-chat-composer-types'

/** Resume uses the session's guarded send slot, never reads or consumes the composer's draft. */
export function useNativeChatPausedContinuation(input: {
  journalItems: readonly AgentJournalRenderItem[]
  submissions: readonly AgentJournalSubmission[]
  isWorking: boolean
  transport: Pick<
    NativeChatStructuredComposerTransport,
    'sessionId' | 'send' | 'sendOut' | 'sendBlockedReason' | 'onError' | 'onSubmitted'
  >
}): NativeChatComposerResume | undefined {
  const t = useTranslate()
  const { transport } = input
  const rows = rowsBesideStreamedText(input.journalItems)
  const turn = useMemo(
    () => latestNativeChatPausedTurn(rows, input.submissions),
    [rows, input.submissions]
  )
  const [attempt, setAttempt] = useState<{
    sessionId: string
    turn: string
    clientMessageId?: string
    state: 'pending' | 'failed' | 'recorded' | 'unconfirmed'
  } | null>(null)
  const flight = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      flight.current = null
    },
    [transport.sessionId]
  )
  const current = attempt?.sessionId === transport.sessionId ? attempt : null
  const submission = current?.clientMessageId
    ? input.submissions.find((send) => send.clientMessageId === current.clientMessageId)
    : undefined
  const pending =
    current?.state === 'pending' ||
    (current?.state === 'recorded' && (!submission || submission.dispatchState === 'pending'))
  const pausedTurn = turn ?? (pending ? current.turn : null)
  const continueText = useMemo(
    () => nativeChatPausedContinueText(rows, input.submissions, pausedTurn),
    [rows, input.submissions, pausedTurn]
  )
  if (pausedTurn === null || (input.isWorking && current?.state !== 'pending')) {
    return undefined
  }
  const returned =
    submission?.dispatchState === 'rejected' && agentJournalSubmissionProvenUnwritten(submission)
  const awaitingRecord =
    current?.turn === pausedTurn &&
    (current.state === 'recorded' || current.state === 'unconfirmed') &&
    !returned
  const disabled =
    pending ||
    awaitingRecord ||
    input.isWorking ||
    transport.sendOut === true ||
    transport.sendBlockedReason !== undefined
  return {
    pending,
    disabled,
    run: () => {
      if (disabled || flight.current || structuredAgentSessionSendOut(transport.sessionId)) {
        return
      }
      const token = Symbol('resume')
      flight.current = token
      const saved = { sessionId: transport.sessionId, turn: pausedTurn }
      let clientMessageId: string | undefined
      const settle = (state: 'failed' | 'recorded' | 'unconfirmed', error?: unknown) => {
        if (flight.current !== token) {
          return
        }
        flight.current = null
        setAttempt({ ...saved, state, clientMessageId })
        if (state !== 'recorded') {
          transport.onError(
            state === 'unconfirmed'
              ? t(
                  'components.native-chat.composer.resumeUnconfirmed',
                  'The continue request is unconfirmed. Wait for the chat to reconnect before retrying.'
                )
              : t(
                  'components.native-chat.composer.resumeFailed',
                  'The chat did not continue. Your draft is unchanged. Check the chat notice and try again.'
                ),
            error === undefined
              ? undefined
              : { errorText: error instanceof Error ? error.message : String(error) }
          )
        }
      }
      setAttempt({ ...saved, state: 'pending' })
      transport.onError(null)
      try {
        const admitted = transport.send(continueText, [], {
          callerKeepsText: true,
          onCreated: (id) => {
            clientMessageId = id
            setAttempt({ ...saved, state: 'pending', clientMessageId: id })
          },
          onSettled: (outcome) =>
            settle(
              outcome === 'recorded'
                ? 'recorded'
                : outcome === 'unconfirmed'
                  ? 'unconfirmed'
                  : 'failed'
            )
        })
        void Promise.resolve(admitted).then(
          (accepted) => {
            if (accepted === false) {
              settle('failed')
            } else {
              transport.onSubmitted?.()
            }
          },
          (error: unknown) => settle('failed', error)
        )
      } catch (error) {
        settle('failed', error)
      }
    }
  }
}
