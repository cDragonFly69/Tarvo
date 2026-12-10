import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'
import type { NativeChatComposerNotice } from '@/components/native-chat/composer/controls/native-chat-composer-notice'
import type { NativeChatUsageLimitAutoContinueState } from '@/components/native-chat/usage/native-chat-usage-limit-auto-continue-setting'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { AGENT_SESSION_QUOTA_PROTECTION_COPY } from '../../../../../shared/agent-session/failures/agent-session-quota-protection-copy'
import { formatUsageLimitResetClock } from '../../../../../shared/agent-session/failures/agent-session-usage-limit'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'

export function isWindowAtQuotaReserve(
  window: { usedPercent: number; resetsAt: number | null } | null | undefined
): boolean {
  if (!window || !Number.isFinite(window.usedPercent)) {
    return false
  }
  if (window.resetsAt !== null && window.resetsAt <= Date.now()) {
    return false
  }
  return window.usedPercent >= 99
}

export function buildQuotaReserveComposerNotice(args: {
  agent: AgentType
  reserveResetsAt: number | undefined
  now?: number
  intlLocale?: string
  usageLimitAutoContinue: NativeChatUsageLimitAutoContinueState | null
  canContinue: boolean
  onContinue: () => void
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
    t
  } = args
  const baseText = t(
    'components.native-chat.failureWords.usageReserveReached',
    AGENT_SESSION_QUOTA_PROTECTION_COPY.usageReserveReached,
    { agent: formatAgentTypeLabel(agent) }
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
  const resetParts = [
    countdownCaption,
    resetClock
      ? t('components.native-chat.usageLimit.resetsAt', 'Resets {{time}}', { time: resetClock })
      : null
  ].filter(Boolean)
  const resetSuffix = resetParts.length > 0 ? ` (${resetParts.join(' · ')})` : ''
  const autoOffSuffix = autoOff
    ? ` · ${t(
        'components.native-chat.usageLimitActions.wontAutoContinueShort',
        'Will not auto-continue after reset'
      )}`
    : ''
  const canDisableAuto = Boolean(
    usageLimitAutoContinue &&
    autoOn &&
    (usageLimitAutoContinue.setEnabled || usageLimitAutoContinue.kind === 'scheduled')
  )
  const canEnableAuto = Boolean(autoOff && usageLimitAutoContinue?.setEnabled)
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
          toast.info(
            t(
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
    text: `${baseText}${resetSuffix}${autoOffSuffix}`,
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
