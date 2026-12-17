// Secondary actions of the quota switch card: wait for reset, dismiss, or stop the task.
import { Loader2, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

export function WorkerQuotaSwitchSecondaryActions({
  locked,
  busy,
  onWait,
  onStop,
  onDismiss
}: {
  locked: boolean
  busy: 'wait' | 'stop' | null
  onWait?: (() => void) | undefined
  onStop?: (() => void) | undefined
  onDismiss?: (() => void) | undefined
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-3 py-2">
      {onWait ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-quota-wait-reset=""
          disabled={locked}
          onClick={onWait}
        >
          {busy === 'wait' ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
          {t('bots.quotaSwitch.waitForReset', 'Wait for quota reset and continue')}
        </Button>
      ) : (
        <span />
      )}
      <div className="ml-auto flex items-center gap-1.5">
        {onDismiss ? (
          <Button type="button" variant="ghost" size="sm" disabled={locked} onClick={onDismiss}>
            {t('bots.quotaFallback.cancel', 'Not now')}
          </Button>
        ) : null}
        {onStop ? (
          <Button
            type="button"
            variant="ghost-destructive"
            size="sm"
            data-quota-stop-task=""
            disabled={locked}
            onClick={onStop}
          >
            {busy === 'stop' ? (
              <Loader2 className="size-3 animate-spin" aria-hidden />
            ) : (
              <Square className="size-3 fill-current" aria-hidden />
            )}
            {t('bots.quotaSwitch.stopTask', 'Stop task')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
