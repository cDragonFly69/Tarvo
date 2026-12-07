import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { useNow } from '@/lib/window-activity/use-now'
import {
  AGENT_SESSION_USAGE_LIMIT_AUTO_CONTINUE_RUNTIME_CAPABILITY,
  AGENT_SESSION_USAGE_LIMIT_CONTINUE_CHOICE_RUNTIME_CAPABILITY
} from '../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  isNativeChatUsageLimitCutSchedulable,
  type NativeChatUsageLimitCut
} from '../../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import {
  nativeChatUsageLimitAutoContinueKind,
  nativeChatUsageLimitAutoContinueUnavailable,
  usageLimitContinueAtForCut,
  usageLimitContinueResetForCut,
  usageLimitContinueStateForCut
} from '../../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-auto-continue'
import type { NativeChatUsageLimitAutoContinueState } from './native-chat-usage-limit-auto-continue-setting'

const invalidatedByClock = (): (() => void) => () => {}

export function useNativeChatUsageLimitAutoContinue(
  target: RuntimeClientTarget,
  sessionId: string,
  cut: NativeChatUsageLimitCut | null
): {
  auto: NativeChatUsageLimitAutoContinueState | null
  /** The host can't auto-continue this chat by this machine's setting: it lacks the feature, or
   *  it's another machine whose own setting is off. */
  unavailable: boolean
  /** When the host lets Continue apply: earlier than the cut's reset once the chat moved accounts. */
  continueAt: number | undefined
} {
  const capability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_USAGE_LIMIT_AUTO_CONTINUE_RUNTIME_CAPABILITY
  )
  const feed = useMemo(() => getStructuredAgentSessionStatusFeed(target), [target])
  const choiceCapability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_USAGE_LIMIT_CONTINUE_CHOICE_RUNTIME_CAPABILITY
  )
  const turnItemId = cut?.turnItemId
  const limited = turnItemId !== undefined
  // An unknown reset still gets one once the chat moves accounts, so every cut listens.
  useEffect(
    () => (capability === 'supported' && limited ? feed.activate() : undefined),
    [capability, limited, feed]
  )
  const subscribe = useCallback(
    (listener: () => void) => feed.subscribeSession(sessionId, listener),
    [feed, sessionId]
  )
  const resetsAt = useSyncExternalStore(subscribe, () =>
    usageLimitContinueResetForCut(feed.getSnapshot().get(sessionId)?.usageLimitContinue, cut)
  )
  // Select one primitive: every status event replaces the summary, and the notice rows read this.
  const readCutState = useCallback(
    () =>
      turnItemId === undefined
        ? undefined
        : usageLimitContinueStateForCut(feed.getSnapshot().get(sessionId)?.usageLimitContinue, {
            turnItemId,
            resetsAt
          }),
    [feed, sessionId, turnItemId, resetsAt]
  )
  const cutState = useSyncExternalStore(subscribe, readCutState)
  const continueAt = useSyncExternalStore(subscribe, () =>
    turnItemId === undefined
      ? undefined
      : usageLimitContinueAtForCut(feed.getSnapshot().get(sessionId)?.usageLimitContinue, {
          turnItemId,
          resetsAt
        })
  )
  const turnEndedAt = cut?.turnEndedAt
  // A row on screen when its cut ages out hides the automatic line; the host alone decides sends.
  // The shared minute clock only re-renders; fresh wall time decides, read on every render.
  const schedulable = useSyncExternalStore(
    invalidatedByClock,
    () =>
      turnItemId !== undefined &&
      isNativeChatUsageLimitCutSchedulable(
        { turnItemId, resetsAt: continueAt, turnEndedAt },
        Date.now()
      )
  )
  useNow(60_000, capability === 'supported' && cutState !== undefined && schedulable)
  const [cancelling, setCancelling] = useState(false)
  const setEnabled = useCallback(
    (enabled: boolean) => {
      if (cancelling || turnItemId === undefined || choiceCapability !== 'supported') {
        return
      }
      setCancelling(true)
      void callStructuredAgentSession(target, 'agentSession.cancelUsageLimitContinue', {
        sessionId,
        turnItemId,
        resetsAt: resetsAt ?? 0,
        cancelled: !enabled
      })
        .catch(() => {
          toast.error(
            translate(
              'components.native-chat.usageLimitAutoContinue.changeFailed',
              "Couldn't change automatic continuation. Try again."
            )
          )
        })
        .finally(() => setCancelling(false))
    },
    [cancelling, turnItemId, choiceCapability, target, sessionId, resetsAt]
  )
  const cancel = useCallback(() => {
    // Read the feed now: the schedule may have changed since this row last rendered.
    if (
      cancelling ||
      turnItemId === undefined ||
      resetsAt === undefined ||
      readCutState() !== 'scheduled'
    ) {
      return
    }
    setCancelling(true)
    void callStructuredAgentSession(target, 'agentSession.cancelUsageLimitContinue', {
      sessionId,
      turnItemId,
      resetsAt
    })
      .catch(() => {
        toast.error(
          translate(
            'components.native-chat.usageLimitAutoContinue.cancelFailed',
            "Couldn't cancel automatic continuation. Try again."
          )
        )
      })
      .finally(() => setCancelling(false))
  }, [cancelling, readCutState, target, sessionId, turnItemId, resetsAt])
  const auto = useMemo<NativeChatUsageLimitAutoContinueState | null>(() => {
    if (capability !== 'supported' || !limited) {
      return null
    }
    const choice =
      choiceCapability === 'supported' ? { setEnabled, changeDisabled: cancelling } : {}
    const kind = nativeChatUsageLimitAutoContinueKind(cutState, {
      schedulable,
      localHost: target.kind === 'local',
      canChoose: choiceCapability === 'supported'
    })
    if (kind === null) {
      // Even before the host publishes a schedule (or when reset time is unknown, e.g. <1% reserve pause),
      // keep the auto-continue vs manual toggle available whenever the host supports the choice.
      return choiceCapability === 'supported' ? { kind: 'off', ...choice } : null
    }
    if (kind === 'scheduled' && continueAt === undefined) {
      return choiceCapability === 'supported' ? { kind: 'waiting', ...choice } : null
    }
    return kind === 'scheduled' && continueAt !== undefined
      ? { kind, resetsAt: continueAt, cancelDisabled: cancelling, cancel, ...choice }
      : { kind: kind === 'scheduled' ? 'waiting' : kind, ...choice }
  }, [
    capability,
    limited,
    continueAt,
    cutState,
    schedulable,
    target.kind,
    cancelling,
    cancel,
    choiceCapability,
    setEnabled
  ])
  const unavailable = nativeChatUsageLimitAutoContinueUnavailable(capability, cutState, {
    localHost: target.kind === 'local',
    canChoose: choiceCapability === 'supported'
  })
  return useMemo(
    () => ({
      auto,
      unavailable,
      continueAt:
        resetsAt === undefined || continueAt === undefined
          ? resetsAt
          : Math.min(resetsAt, continueAt)
    }),
    [auto, unavailable, resetsAt, continueAt]
  )
}
