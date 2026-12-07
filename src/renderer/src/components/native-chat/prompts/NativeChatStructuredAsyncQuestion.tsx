import { asyncQuestionSourceScope } from '../../../../../shared/native-chat/input/native-chat-ask'
import { structuredAgentSessionPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { structuredAgentSessionHostKey } from '../../../runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'
import type { useStructuredAgentSession } from '../session/structured/use-structured-agent-session'
import { nativeChatAskDismissKey } from '../../../../../shared/native-chat/input/questions/native-chat-ask-dismiss-key'
import { useEffect, useMemo, useState, type MutableRefObject } from 'react'
import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import type { AgentJournalSubmission } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  nativeChatAnswerOperationPending,
  type NativeChatAnswerOperation,
  formatAskAnswer
} from '../../../../../shared/native-chat/input/questions/native-chat-ask-answer'
import { nativeChatAnswerSendIntent } from '../../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'
import { NativeChatQuestionCard } from './NativeChatQuestionCard'
import {
  NativeChatAsyncQuestionStrip,
  nativeChatAsyncQuestionAnswersInComposer
} from './NativeChatAsyncQuestionStrip'
import type { NativeChatLiveSession } from '../session/terminal/read/native-chat-live-session-contract'
import { useNativeChatAsyncQuestions } from './use-native-chat-async-questions'
import { projectionBesideStreamedText } from '../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import {
  useStructuredAgentSessionAsyncQuestionSkip,
  type StructuredAgentSessionAsyncQuestionSkip
} from './use-structured-agent-session-async-question-skip'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const NO_SUBMISSIONS: readonly AgentJournalSubmission[] = []

type PromptAnswerOperation = NativeChatAnswerOperation & { promptKey: string }

/** Async questions leave the composer usable; the next ordinary send answers them, and Skip hides
 *  them on every device where the host saves it, else on this screen only. */
export function NativeChatStructuredAsyncQuestion({
  paneKey,
  skip,
  session,
  sourceKey,
  sourceScope,
  blocked = false,
  send,
  sendFollowUp,
  queuedCards,
  submissions = NO_SUBMISSIONS,
  focusComposer,
  composerAnswerActiveRef
}: {
  paneKey: string
  focusComposer?: () => void
  /** Kept in sync while a composer-answered async question strip is visible so plain sends steer instead of queuing. */
  composerAnswerActiveRef?: MutableRefObject<boolean>
  /** The host's saved Skip; absent on a host that keeps none. */
  skip?: StructuredAgentSessionAsyncQuestionSkip
  sourceKey: string
  sourceScope: string
  blocked?: boolean
  session: Pick<NativeChatLiveSession, 'messages' | 'readPhase'>
  send: NativeChatStructuredComposerTransport['send']
  sendFollowUp?: NativeChatStructuredComposerTransport['sendFollowUp']
  queuedCards?: readonly Pick<QueuedMessageCard, 'text'>[]
  submissions?: readonly AgentJournalSubmission[]
}): React.JSX.Element | null {
  const [operation, setOperation] = useState<PromptAnswerOperation | null>(null)
  const queuedTexts = useMemo(() => queuedCards?.map((card) => card.text), [queuedCards])
  const { prompt, dismiss, ownerKey, answerPending } = useNativeChatAsyncQuestions({
    paneKey,
    sourceKey,
    sourceScope,
    viewKey: paneKey,
    messages: session.messages,
    settled: session.readPhase === 'ready' && !blocked,
    queuedTexts,
    skip
  })
  // A send's evidence is its own row or submission, never a streamed reply's text.
  const structure = projectionBesideStreamedText(session.messages)
  const operationPending = useMemo(
    () => nativeChatAnswerOperationPending(operation, structure, submissions),
    [operation, structure, submissions]
  )
  const promptKey = prompt ? JSON.stringify([ownerKey, nativeChatAskDismissKey(prompt)]) : null
  const isSubmitting = answerPending || (operation?.promptKey === promptKey && operationPending)
  const answersInComposer = Boolean(
    prompt && nativeChatAsyncQuestionAnswersInComposer(prompt) && !isSubmitting
  )
  useEffect(() => {
    if (!composerAnswerActiveRef) {
      return
    }
    composerAnswerActiveRef.current = answersInComposer
    return () => {
      composerAnswerActiveRef.current = false
    }
  }, [answersInComposer, composerAnswerActiveRef])
  if (!prompt || !promptKey) {
    return null
  }
  if (nativeChatAsyncQuestionAnswersInComposer(prompt)) {
    return (
      <NativeChatAsyncQuestionStrip
        key={promptKey}
        prompt={prompt}
        isSubmitting={isSubmitting}
        onSkip={dismiss}
        onFocusComposer={focusComposer}
      />
    )
  }
  return (
    <NativeChatQuestionCard
      key={promptKey}
      prompt={prompt}
      isSubmitting={isSubmitting}
      onAnswer={(selections) => {
        const current: PromptAnswerOperation = { promptKey, inFlight: true }
        const sent = send(formatAskAnswer(prompt, selections), [], {
          ...nativeChatAnswerSendIntent(sendFollowUp),
          callerKeepsText: true,
          onCreated: (id) => {
            current.clientMessageId = id
          },
          onSettled: () =>
            setOperation((active) =>
              active === current ? { ...current, inFlight: false } : active
            )
        })
        if (sent) {
          setOperation(current)
        }
      }}
      onCancel={dismiss}
    />
  )
}

function NativeChatHostAsyncQuestion({
  target,
  sessionId,
  ...props
}: Omit<React.ComponentProps<typeof NativeChatStructuredAsyncQuestion>, 'skip'> & {
  target: RuntimeClientTarget
  sessionId: string
}): React.JSX.Element | null {
  const skip = useStructuredAgentSessionAsyncQuestionSkip(target, sessionId)
  return <NativeChatStructuredAsyncQuestion {...props} skip={skip} />
}

/** Steers plain composer sends into the active turn while a free-text async question strip is open. */
export function useNativeChatAsyncQuestionComposerTransport(
  transport: NativeChatStructuredComposerTransport,
  composerAnswerActiveRef: MutableRefObject<boolean>
): NativeChatStructuredComposerTransport {
  return useMemo(
    () => ({
      ...transport,
      send: (text, attachments, request) => {
        const answerIntent =
          composerAnswerActiveRef.current && request?.alternate === undefined
            ? nativeChatAnswerSendIntent(transport.sendFollowUp)
            : undefined
        return transport.send(
          text,
          attachments,
          answerIntent ? { ...request, ...answerIntent } : request
        )
      }
    }),
    [composerAnswerActiveRef, transport]
  )
}

export function nativeChatStructuredAsyncQuestion(
  props: Pick<NativeChatStructuredViewProps, 'target' | 'agent' | 'sessionId' | 'tabId'>,
  controller: Pick<
    ReturnType<typeof useStructuredAgentSession>,
    'epoch' | 'prompts' | 'submissions'
  >,
  session: Pick<NativeChatLiveSession, 'messages' | 'readPhase'>,
  transport: Pick<NativeChatStructuredComposerTransport, 'send' | 'sendFollowUp'>,
  submits: {
    queuedMessages: { cards: readonly Pick<QueuedMessageCard, 'text'>[] }
    rows?: { waitingAgentMail: { focusComposer?: () => void } }
  },
  composerAnswerActiveRef?: MutableRefObject<boolean>
): React.JSX.Element {
  const { agent, sessionId } = props
  const { epoch } = controller
  return (
    <NativeChatHostAsyncQuestion
      target={props.target}
      sessionId={sessionId}
      focusComposer={submits.rows?.waitingAgentMail.focusComposer}
      composerAnswerActiveRef={composerAnswerActiveRef}
      paneKey={structuredAgentSessionPaneKey(props.tabId, sessionId)}
      session={session}
      submissions={controller.submissions}
      send={transport.send}
      sendFollowUp={transport.sendFollowUp}
      queuedCards={submits.queuedMessages.cards}
      blocked={controller.prompts[0] != null}
      sourceKey={JSON.stringify([
        'journal',
        structuredAgentSessionHostKey(props.target),
        agent,
        sessionId,
        epoch
      ])}
      sourceScope={asyncQuestionSourceScope({ kind: 'journal', agent, sessionId, epoch })}
    />
  )
}
