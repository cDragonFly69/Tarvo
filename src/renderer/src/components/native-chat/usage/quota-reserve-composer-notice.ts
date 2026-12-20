import { createElement } from 'react'
import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'
import type { NativeChatComposerNotice } from '@/components/native-chat/composer/controls/native-chat-composer-notice'
import type { NativeChatUsageLimitAutoContinueState } from '@/components/native-chat/usage/native-chat-usage-limit-auto-continue-setting'
import { QuotaReserveNoticeContent } from '@/components/native-chat/usage/QuotaReserveNoticeContent'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { formatUsageLimitResetClock } from '../../../../../shared/agent-session/failures/agent-session-usage-limit'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import { quotaReserveReached } from '../../../../../shared/agent-usage/rate-limits/quota-reserve-threshold'

export function isWindowAtQuotaReserve(
  window: { usedPercent: number; resetsAt: number | null } | null | undefined
): boolean {
  if (!window || !Number.isFinite(window.usedPercent)) {
    return false
  }
  if (window.resetsAt !== null && window.resetsAt <= Date.now()) {
    return false
  }
  return quotaReserveReached(window.usedPercent)
}

export function buildQuotaReserveComposerNotice(args: {
  agent: AgentType
  reserveResetsAt: number | undefined
  now?: number
  intlLocale?: string
  usageLimitAutoContinue: NativeChatUsageLimitAutoContinueState | null
  canContinue: boolean
  onContinue: () => void
  onDontContinueAfterReset?: () => void
  t: Translate
}): NativeChatComposerNotice {
  const {
    agent,
    reserveResetsAt,
    now = Date.now(),
    intlLocale = 'en',
    usageLimitAutoContinue,
    canContinue,
    onContinue,
    onDontContinueAfterReset,
    t
  } = args
  const agentLabel = formatAgentTypeLabel(agent)
  const headline = t(
    'components.native-chat.failureWords.usageReserveHeadline',
    '{{agent}} quota protection active (≤ 1% left)',
    { agent: agentLabel }
  )
  const baseSubtext = t(
    'components.native-chat.failureWords.usageReserveSubtext',
    'Resume after reset or switch accounts'
  )
  const hasResetAt =
    reserveResetsAt !== undefined && Number.isFinite(reserveResetsAt) && reserveResetsAt > 0
  const resetClock = hasResetAt ? formatUsageLimitResetClock(reserveResetsAt) : null
  const countdownCaption = hasResetAt
    ? formatResetsInCaption(reserveResetsAt, now, intlLocale, t)
    : null
  const autoOn =
    usageLimitAutoContinue?.kind === 'scheduled' || usageLimitAutoContinue?.kind === 'waiting'
  const autoOff = usageLimitAutoContinue?.kind === 'off'
  const resetLabel =
    countdownCaption && resetClock
      ? `${countdownCaption} · ${resetClock}`
      : (countdownCaption ??
        (resetClock
          ? t('components.native-chat.usageLimit.resetsAt', 'Resets {{time}}', { time: resetClock })
          : null))
  const subtext = autoOff
    ? `${baseSubtext} · ${t(
        'components.native-chat.usageLimitActions.wontAutoContinueShort',
        'Will not auto-continue after reset'
      )}`
    : baseSubtext
  const fallbackText = resetLabel
    ? `${headline} (${resetLabel}) ${subtext}`
    : `${headline} ${subtext}`
  const canDisableAuto = Boolean(
    onDontContinueAfterReset ||
    (usageLimitAutoContinue &&
      autoOn &&
      (usageLimitAutoContinue.setEnabled || usageLimitAutoContinue.kind === 'scheduled'))
  )
  const canEnableAuto = Boolean(!canDisableAuto && autoOff && usageLimitAutoContinue?.setEnabled)
  const secondaryAction = canDisableAuto
    ? {
        label: t(
          'components.native-chat.usageLimitActions.dontContinueAfterReset',
          "Don't continue after reset"
        ),
        disabled: usageLimitAutoContinue?.changeDisabled,
        onClick: () => {
          if (usageLimitAutoContinue?.setEnabled) {
            usageLimitAutoContinue.setEnabled(false)
          } else if (usageLimitAutoContinue?.kind === 'scheduled') {
            usageLimitAutoContinue.cancel()
          }
          onDontContinueAfterReset?.()
          toast.info(
            onDontContinueAfterReset
              ? t(
                  'components.native-chat.usageLimitActions.taskTerminatedNextSessionToast',
                  'Task stopped. Your next message will start a new session with the previous context.'
                )
              : t(
                  'components.native-chat.usageLimitActions.autoContinueDisabledToast',
                  'Auto-continue is off. This task will not resume automatically after quota resets.'
                )
          )
        }
      }
    : canEnableAuto
      ? {
          label: t(
            'components.native-chat.usageLimitActions.autoContinueAfterReset',
            'Auto-continue after reset'
          ),
          disabled: usageLimitAutoContinue?.changeDisabled,
          onClick: () => {
            usageLimitAutoContinue?.setEnabled?.(true)
            toast.info(
              t(
                'components.native-chat.usageLimitActions.autoContinueEnabledToast',
                'Auto-continue is on. This task will resume automatically after quota resets.'
              )
            )
          }
        }
      : undefined
  return {
    key: 'quota-reserve-pause',
    kind: 'warning',
    text: fallbackText,
    content: createElement(QuotaReserveNoticeContent, {
      headline,
      resetLabel,
      subtext
    }),
    ...(secondaryAction ? { secondaryAction } : {}),
    ...(canContinue
      ? {
          action: {
            label: t('components.native-chat.interruptedContinue.continue', 'Continue'),
            primary: true,
            onClick: onContinue
          }
        }
      : {})
  }
}
