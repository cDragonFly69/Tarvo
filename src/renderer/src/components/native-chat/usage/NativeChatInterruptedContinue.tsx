import { useNativeChatUsageLimitAutoContinue } from '@/components/native-chat/usage/use-native-chat-usage-limit-auto-continue'
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useResetCountdownClock } from '@/components/status-bar/usage/useResetCountdownClock'
import { useSessionPayAsYouGoRoute } from './use-session-pay-as-you-go-route'

import { wslHostDistroForTarget } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { useAppStore } from '@/store/index'
import { AGENT_SESSION_SEND_USAGE_LIMIT_CONTINUATION_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import { completeNativeChatStructuredUserAction } from '@/components/native-chat/composer/submit/native-chat-structured-user-action'
import {
  getStructuredAgentSessionPendingSends,
  publishStructuredAgentSessionSends,
  type StructuredAgentSessionPendingSend
} from '@/components/native-chat/session/structured/delivery/structured-agent-session-pending-sends'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalCardSubmission } from '../../../../../shared/agent-session/requests/agent-session-queued-submission'
import { latestNativeChatTavroStopCut } from '../../../../../shared/native-chat/transcript/continuation/native-chat-tavro-stop-cut'
import { rowsBesideStreamedText } from '../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import {
  latestNativeChatUsageLimitCut,
  NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE
} from '../../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import { AGENT_SESSION_CONTINUE_INTERRUPTED_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/stopping/agent-session-continue-interrupted-capability'
import {
  failNativeChatInterruptedContinue,
  nativeChatInterruptedContinueState,
  NO_NATIVE_CHAT_INTERRUPTED_CONTINUE_ATTEMPT,
  nativeChatInterruptedContinueAccepted
} from '../../../../../shared/native-chat/transcript/continuation/native-chat-interrupted-continue'
import type { NativeChatTavroStopView } from '@/components/native-chat/messages/notices/native-chat-tavro-stop-context'
import { useStructuredAgentSessionHostLabel } from '@/components/native-chat/pane/ownership/use-structured-agent-session-host-label'
import { useNativeChatTargetRestartResuming } from '@/components/native-chat-recovery/offers/native-chat-restart-runtimes'
import { useNativeChatLaunchResumePending } from '@/components/native-chat-recovery/offers/native-chat-launch-resume-decision'
import type {
  NativeChatComposerNotice,
  NativeChatComposerNoticeContent
} from '@/components/native-chat/composer/controls/native-chat-composer-notice'
import { readAgentJournalTurn } from '../../../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { latestNativeChatTurnSinceRequest } from '../../../../../shared/native-chat/transcript/continuation/native-chat-tavro-stop-cut'
import { buildQuotaReserveComposerNotice } from './quota-reserve-composer-notice'
import {
  findQuotaReserveWindow,
  readAgentRateLimits
} from '../../../../../shared/agent-usage/rate-limits/agent-rate-limit-lookup'
import {
  markQuotaReserveSessionTerminated,
  useQuotaReserveSessionTerminated,
  useQuotaReserveTerminatedSendTransport
} from './quota-reserve-terminated-sessions'
import type { NativeChatStructuredComposerTransport } from '@/components/native-chat/composer/submit/native-chat-structured-composer-transport'
import type { NativeChatFileLinkContext } from '@/components/native-chat/links/actions/native-chat-file-link-context'
import type { NativeChatStructuredViewProps } from '@/components/native-chat/native-chat-view-types'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'
import { retryLastUserPrompt } from '../messages/notices/native-chat-retry-prompt'

export type NativeChatInterruptedContinuation = {
  /** Host identity and continuation availability for the cut’s transcript row. */
  view: NativeChatTavroStopView
  /** Show a failed Continue until retry, dismissal or continuation from any client. */
  continueError: (NativeChatComposerNoticeContent & { onDismiss: () => void }) | null
  /** Show above the composer when the chat is paused due to <= 1% quota protection. */
  quotaReserveNotice: NativeChatComposerNotice | null
  /** Composer transport wrapped so sending after "Don't continue after reset" opens a new session with memory. */
  composerTransport: NativeChatStructuredComposerTransport
}

/** Offer continuation on the latest uncontinued stop cut; older hosts without this operation use ordinary sends. */
export function useNativeChatInterruptedContinuation(input: {
  pane: Pick<NativeChatStructuredViewProps, 'tabId' | 'groupId' | 'sessionId' | 'target' | 'agent'>
  journalItems: readonly AgentJournalRenderItem[]
  submissions: readonly AgentJournalCardSubmission[]
  /** Also true while the host may take no turn: Continue starts one. */
  isWorking: boolean
  /** Stable; a Continue click is the user's newer action, so it clears the composer's error. */
  reportComposerError: (text: null) => void
  /** Returns keyboard focus when the admitted control leaves the transcript. */
  focusComposer: () => void
  /** The composer's send; false when the chat took nothing. */
  transport: NativeChatStructuredComposerTransport
  composerTransport: NativeChatStructuredComposerTransport
  directory: NativeChatFileLinkContext | null
  epoch: string | null
  messages: readonly NativeChatMessage[]
  pending: readonly Pick<StructuredAgentSessionPendingSend, 'phase'>[]
}): NativeChatInterruptedContinuation {
  const t = useTranslate()
  const { reportComposerError, focusComposer, transport, pane } = input
  const { target, sessionId, agent } = pane
  const hostLabel = useStructuredAgentSessionHostLabel(target)
  const wslDistro = useAppStore((s) => wslHostDistroForTarget(target, s.runtimeEnvironments))
  const agentRateLimits = useAppStore((s) => readAgentRateLimits(s.rateLimits, agent))
  const skipQuotaReserve = useSessionPayAsYouGoRoute({
    agent,
    sessionId,
    isLocal: target.kind === 'local' && !transport.sessionPending
  })
  const capability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_CONTINUE_INTERRUPTED_RUNTIME_CAPABILITY
  )
  const usageCapability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_SEND_USAGE_LIMIT_CONTINUATION_RUNTIME_CAPABILITY
  )
  // Suppress continuation during local launch resume; paired servers own their own chats.
  const launchPending = useNativeChatLaunchResumePending() && target.kind === 'local'
  const resuming = useNativeChatTargetRestartResuming(target).includes(sessionId) || launchPending
  // Both cuts read turn, status and request rows, so a streamed reply's text revision keeps them.
  const structureRows = rowsBesideStreamedText(input.journalItems)
  const cut = useMemo(
    () => latestNativeChatTavroStopCut(structureRows, input.submissions),
    [structureRows, input.submissions]
  )
  // Any host: Continue past a usage limit is the person's own message, which every host takes.
  const usageLimitCut = useMemo(
    () => latestNativeChatUsageLimitCut(structureRows, input.submissions),
    [structureRows, input.submissions]
  )
  const {
    auto: usageLimitAutoContinue,
    unavailable: usageLimitAutoContinueUnavailable,
    continueAt: usageLimitContinueAt
  } = useNativeChatUsageLimitAutoContinue(target, sessionId, usageLimitCut)
  const [attempt, setAttempt] = useState(NO_NATIVE_CHAT_INTERRUPTED_CONTINUE_ATTEMPT)
  const [usageFailure, setUsageFailure] = useState<string | null>(null)
  if (usageFailure !== null && input.pending.some((entry) => entry.phase === 'sending')) {
    setUsageFailure(null)
  }
  const {
    continueAvailable,
    offeredTurnItemId: offered,
    failed: failedHere
  } = nativeChatInterruptedContinueState({
    capability,
    cut,
    isWorking: input.isWorking,
    resuming,
    attempt
  })
  const latestTurn = useMemo(
    () => latestNativeChatTurnSinceRequest(structureRows, input.submissions),
    [structureRows, input.submissions]
  )
  const quotaReserveTurnKey = usageLimitCut?.turnItemId ?? latestTurn?.turnItem.itemId ?? null
  const quotaReserveTerminated = useQuotaReserveSessionTerminated(sessionId, quotaReserveTurnKey)
  const usageLimitTurnItemId =
    usageLimitCut &&
    !quotaReserveTerminated &&
    !input.isWorking &&
    !resuming &&
    !input.pending.some((entry) => entry.phase === 'sending') &&
    !transport.sendOut &&
    transport.sendBlockedReason === undefined
      ? usageLimitCut.turnItemId
      : null
  const continueUsageLimit = useCallback(
    (hadFocus = false): void => {
      if (
        usageLimitTurnItemId === null ||
        usageCapability === 'unknown' ||
        getStructuredAgentSessionPendingSends(sessionId).some((entry) => entry.phase === 'sending')
      ) {
        return
      }
      const turnItemId = usageLimitTurnItemId
      setUsageFailure(null)
      reportComposerError(null)
      // Keeping the draft must not keep the previous send's error.
      publishStructuredAgentSessionSends(sessionId, { notice: null })
      const admission = transport.send(NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE, [], {
        callerKeepsText: true,
        ...(usageCapability === 'supported'
          ? { usageLimitContinuationOfTurnItemId: turnItemId }
          : {}),
        onSettled: (outcome) => {
          if (outcome === 'returned') {
            setUsageFailure(turnItemId)
          }
        }
      })
      if (admission === false) {
        setUsageFailure(turnItemId)
      } else {
        completeNativeChatStructuredUserAction(
          agent,
          transport,
          admission === true ? transport.onSubmitted : undefined
        )
        if (hadFocus) {
          focusComposer()
        }
      }
    },
    [
      usageLimitTurnItemId,
      usageCapability,
      sessionId,
      reportComposerError,
      focusComposer,
      agent,
      transport
    ]
  )
  const continueNow = useCallback((): void => {
    if (offered === null) {
      return
    }
    const turnItemId = offered
    setAttempt({ asked: turnItemId, failedOn: null })
    reportComposerError(null)
    void nativeChatInterruptedContinueAccepted(
      callStructuredAgentSession<{ outcome?: string }>(target, 'agentSession.continueInterrupted', {
        sessionId,
        turnItemId
      })
    ).then((accepted) => {
      if (!accepted) {
        setAttempt((current) => failNativeChatInterruptedContinue(current, turnItemId))
      }
    })
  }, [offered, target, sessionId, reportComposerError])
  const remoteHost = target.kind === 'environment'
  const retryLatest = useRef({ messages: input.messages, transport: input.transport })
  useLayoutEffect(() => {
    retryLatest.current = { messages: input.messages, transport: input.transport }
  }, [input.messages, input.transport])
  const retryLastTurn = useCallback(() => {
    const { messages, transport } = retryLatest.current
    retryLastUserPrompt(messages, transport)
  }, [])
  const view = useMemo(
    () => ({
      hostLabel,
      remoteHost,
      wslDistro,
      continueAvailable,
      offeredTurnItemId: offered,
      continueNow,
      retryLastTurn,
      usageLimitTurnItemId,
      usageLimitAutoContinue,
      usageLimitAutoContinueUnavailable,
      usageLimitContinueAt,
      onUsageLimitHandOffStarted:
        usageLimitAutoContinue?.setEnabled &&
        (usageLimitAutoContinue.kind === 'scheduled' || usageLimitAutoContinue.kind === 'waiting')
          ? () => usageLimitAutoContinue.setEnabled?.(false)
          : usageLimitAutoContinue?.kind === 'scheduled'
            ? usageLimitAutoContinue.cancel
            : undefined,
      usageLimitContinueDisabled: usageCapability === 'unknown',
      continueUsageLimit
    }),
    [
      hostLabel,
      remoteHost,
      wslDistro,
      continueAvailable,
      offered,
      continueNow,
      retryLastTurn,
      usageLimitTurnItemId,
      usageLimitAutoContinue,
      usageLimitAutoContinueUnavailable,
      usageLimitContinueAt,
      usageCapability,
      continueUsageLimit
    ]
  )
  const failedText = t(
    'components.native-chat.interruptedContinue.failed',
    "Couldn't continue this chat. Try again, or send a message."
  )
  const usageFailedHere = usageFailure !== null && usageFailure === usageLimitCut?.turnItemId
  const latestTurnInterrupted =
    latestTurn !== null &&
    (readAgentJournalTurn(latestTurn.turnItem.body)?.state === 'interrupted' ||
      latestTurn.verdict === 'interruption' ||
      latestTurn.verdict === 'cancellation')
  const reserveWindow = skipQuotaReserve ? null : findQuotaReserveWindow(agentRateLimits)
  const pausedByQuotaReserve =
    !input.isWorking &&
    !quotaReserveTerminated &&
    (usageLimitCut?.reserve === true || (latestTurnInterrupted && reserveWindow !== null))
  const terminatePausedQuotaReserveTask = useCallback((): void => {
    if (quotaReserveTurnKey) {
      markQuotaReserveSessionTerminated(sessionId, quotaReserveTurnKey)
    }
  }, [sessionId, quotaReserveTurnKey])
  const reserveResetsAt = usageLimitCut?.resetsAt ?? reserveWindow?.resetsAt ?? undefined
  const intlLocale = useIntlLocale()
  const countdownNow = useResetCountdownClock(pausedByQuotaReserve ? [reserveResetsAt] : [])
  const quotaReserveNotice = useMemo<NativeChatComposerNotice | null>(
    () =>
      pausedByQuotaReserve
        ? buildQuotaReserveComposerNotice({
            agent,
            reserveResetsAt,
            now: countdownNow,
            intlLocale,
            usageLimitAutoContinue,
            canContinue: usageLimitTurnItemId !== null && usageCapability !== 'unknown',
            onContinue: () => continueUsageLimit(false),
            onDontContinueAfterReset: terminatePausedQuotaReserveTask,
            t
          })
        : null,
    [
      pausedByQuotaReserve,
      t,
      agent,
      reserveResetsAt,
      countdownNow,
      intlLocale,
      usageLimitAutoContinue,
      usageLimitTurnItemId,
      usageCapability,
      continueUsageLimit,
      terminatePausedQuotaReserveTask
    ]
  )
  const activeComposerTransport = useQuotaReserveTerminatedSendTransport(
    quotaReserveTerminated,
    input.composerTransport,
    input.pane,
    input.directory,
    { epoch: input.epoch, messages: input.messages }
  )
  return {
    view,
    quotaReserveNotice,
    composerTransport: activeComposerTransport,
    continueError: usageFailedHere
      ? { text: failedText, onDismiss: () => setUsageFailure(null) }
      : failedHere
        ? {
            text: failedText,
            onDismiss: () => setAttempt((current) => ({ ...current, failedOn: null }))
          }
        : null
  }
}

export function NativeChatInterruptedContinueButton({
  onContinue,
  disabled,
  label,
  explanation: shownExplanation
}: {
  onContinue: (hadFocus?: boolean) => void
  disabled?: boolean
  label?: string
  /** What Continue does here, when it is not picking up a reply Tavro's stop cut off. */
  explanation?: string
}): React.JSX.Element {
  const t = useTranslate()
  const explanationId = useId()
  const explanation =
    shownExplanation ??
    t(
      'components.native-chat.interruptedContinue.explanation',
      'Continue, and the agent first checks whether its last step finished.'
    )
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="xs"
            aria-describedby={explanationId}
            onClick={(event) =>
              onContinue(event.currentTarget === event.currentTarget.ownerDocument.activeElement)
            }
            disabled={disabled}
          >
            <Play />
            {label ?? t('components.native-chat.interruptedContinue.continue', 'Continue')}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {explanation}
        </TooltipContent>
      </Tooltip>
      <span id={explanationId} className="sr-only">
        {explanation}
      </span>
    </>
  )
}
