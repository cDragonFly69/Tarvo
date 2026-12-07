import { useMemo, useSyncExternalStore } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { useTranslate } from '@/i18n/use-translate'
import {
  agentSessionCompactionAdvice,
  agentSessionCompactionEvidence,
  isAgentSessionCompactionAdviceDismissed,
  type AgentSessionCompactionDismissal
} from '../../../../../shared/agent-session/conversation-context/agent-session-compaction-advice'
import { createPromptDismissalStore } from '../../../../../shared/native-chat/input/prompt-dismissal-store'
import { rowsBesideStreamedText } from '../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { agentSessionContextFloorSequence } from '../../../../../shared/agent-session/conversation-context/agent-session-context-clear'
import type { useStructuredAgentSession } from '../session/structured/use-structured-agent-session'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  nativeChatNoticeFromError,
  type NativeChatComposerNotice,
  type NativeChatComposerNoticeContent
} from '../composer/controls/native-chat-composer-notice'

type AdviceState = {
  dismissal?: AgentSessionCompactionDismissal
  pending?: true
  error?: NativeChatComposerNoticeContent
  contextSequence?: number
}

const adviceStates = createPromptDismissalStore<AdviceState>()
const COMPACTION_KEEP_INSTRUCTIONS =
  'Preserve the user’s goals, constraints, decisions, unfinished work, and key file locations.'

type AdviceController = Pick<
  ReturnType<typeof useStructuredAgentSession>,
  | 'epoch'
  | 'contextUsage'
  | 'contextFloor'
  | 'journalItems'
  | 'optionSnapshot'
  | 'runConversationCommand'
  | 'compactInstructions'
>

export function useNativeChatCompactionAdvice({
  sessionId,
  target,
  controller,
  available
}: {
  sessionId: string
  target: RuntimeClientTarget
  controller: AdviceController
  available: boolean
}): NativeChatComposerNotice | null {
  const t = useTranslate()
  const model = controller.optionSnapshot.find((option) => option.id === 'model')
  const scope = JSON.stringify([
    target.kind,
    target.kind === 'local' ? null : target.environmentId,
    sessionId,
    controller.epoch,
    model?.kind.currentValue,
    model?.activeValue
  ])
  const state = useSyncExternalStore(adviceStates.subscribe, () => adviceStates.read(scope))
  const rows = rowsBesideStreamedText(controller.journalItems)
  const usage = controller.contextUsage
  const floor = agentSessionContextFloorSequence(controller.contextFloor, controller.epoch)
  const evidence = useMemo(
    () => agentSessionCompactionEvidence(rows, usage, floor),
    [rows, usage, floor]
  )
  const advice = agentSessionCompactionAdvice(
    evidence.currentUsageIsFresh ? usage : null,
    evidence.recentGrowth
  )
  const canRun = available && model?.valueSource !== 'dispatched'
  const readCurrent = useLatestHandler(() => ({ scope, contextSequence: evidence.contextSequence }))
  const dismiss = useLatestHandler(() => {
    if (advice && !adviceStates.read(scope)?.pending) {
      adviceStates.write(scope, {
        dismissal: { advice, contextSequence: evidence.contextSequence }
      })
    } else if (!advice) {
      adviceStates.forget(scope)
    }
  })
  const run = useLatestHandler(async () => {
    if (!canRun || !advice || adviceStates.read(scope)?.pending) {
      return
    }
    const request: AdviceState = {
      pending: true,
      dismissal: { advice, contextSequence: evidence.contextSequence }
    }
    adviceStates.write(scope, request)
    const failed = t('compactionAdvice.failed', 'Could not confirm context compaction.')
    try {
      const outcome = await controller.runConversationCommand(
        'compact',
        controller.compactInstructions ? COMPACTION_KEEP_INSTRUCTIONS : undefined
      )
      if (outcome.accepted && !outcome.error) {
        const current = readCurrent()
        adviceStates.write(scope, {
          dismissal: {
            advice,
            contextSequence:
              current.scope === scope ? current.contextSequence : evidence.contextSequence
          }
        })
      } else {
        adviceStates.write(scope, {
          contextSequence: evidence.contextSequence,
          error: { text: outcome.error ?? failed }
        })
      }
    } catch (error) {
      adviceStates.write(scope, {
        contextSequence: evidence.contextSequence,
        error: nativeChatNoticeFromError(error, failed)
      })
    }
  })
  if (state?.pending) {
    return {
      key: 'context-compaction',
      kind: 'context',
      text: t('compactionAdvice.pending', 'Compacting context…'),
      action: {
        label: t('compactionAdvice.compact', 'Compact'),
        disabled: true,
        onClick: () => void run()
      }
    }
  }
  if (state?.error && evidence.contextSequence <= (state.contextSequence ?? 0)) {
    return {
      ...state.error,
      key: 'context-compaction',
      kind: 'error',
      action: {
        label: t('compactionAdvice.retry', 'Retry'),
        disabled: !canRun || !advice,
        onClick: () => void run()
      },
      onDismiss: dismiss
    }
  }
  if (
    !canRun ||
    !advice ||
    isAgentSessionCompactionAdviceDismissed(advice, evidence.contextSequence, state?.dismissal)
  ) {
    return null
  }
  const percent = Math.round((advice.usedTokens / advice.boundaryTokens) * 100)
  const text =
    advice.reason === 'growth'
      ? t(
          'compactionAdvice.growth',
          'Context is growing quickly and may reach its limit on another similar turn. Compact before continuing?'
        )
      : advice.boundary === 'automatic'
        ? t(
            'compactionAdvice.automatic',
            'Context has reached {{percent}}% of the reported auto-compaction threshold. Compact early?',
            { percent }
          )
        : t(
            'compactionAdvice.window',
            'Context uses {{percent}}% of its window. Compact before continuing?',
            { percent }
          )
  return {
    key: 'context-compaction',
    kind: 'context',
    text: advice.estimated
      ? t('compactionAdvice.estimated', 'Estimate from the last request: {{text}}', { text })
      : text,
    action: { label: t('compactionAdvice.compact', 'Compact'), onClick: () => void run() },
    onDismiss: dismiss,
    dismissLabel: t('compactionAdvice.notNow', 'Not now')
  }
}
