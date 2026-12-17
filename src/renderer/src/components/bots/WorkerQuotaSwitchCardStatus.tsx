// The one-line outcome row after a handover, wait-for-reset or stop action succeeds.
import { Check, Square, TriangleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

export function WorkerQuotaSwitchCardStatus({
  kind,
  label,
  waitOutcome
}: {
  kind: 'saved' | 'wait' | 'stop'
  label?: string
  waitOutcome?: { scheduled: boolean; resetsAt?: number } | null
}): React.JSX.Element {
  const t = useTranslate()
  const waitFailed = kind === 'wait' && waitOutcome?.scheduled === false
  const text =
    kind === 'saved'
      ? t(
          'bots.quotaFallback.confirmedText',
          'Switched to {{config}}. The bot is continuing the task.',
          { config: label ?? '' }
        )
      : kind === 'wait'
        ? waitFailed
          ? t(
              'bots.quotaSwitch.waitUnavailable',
              'Auto-continue could not be scheduled for this worker. Enable it from the chat when its reset time is known.'
            )
          : t(
              'bots.quotaSwitch.waitConfirmed',
              'Auto-continue is on. This task resumes when the quota resets.'
            )
        : t('bots.quotaSwitch.stopConfirmed', 'The paused task was stopped and closed.')
  return (
    <div role="status" className="flex items-center gap-2 px-3 py-2.5 text-xs text-foreground">
      {kind === 'stop' ? (
        <Square className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      ) : waitFailed ? (
        <TriangleAlert className="size-3.5 shrink-0 text-status-warning" aria-hidden />
      ) : (
        <Check className="size-3.5 shrink-0 text-status-success" aria-hidden />
      )}
      <span className="min-w-0">{text}</span>
    </div>
  )
}
