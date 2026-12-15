// Header and blocked-worker context strip of the quota fallback Needs-You card.
import { Loader2 } from 'lucide-react'
import { GaugeMaxIcon } from '@/components/icons/GaugeMaxIcon'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { BotWorkerQuotaFallbackBlock } from '../../../../shared/bots/bot-worker-quota-fallback'
import { quotaFallbackAgentLabel } from './bot-worker-quota-fallback-options'

const PILL =
  'rounded-sm border border-border bg-background px-1.5 py-px font-mono text-2xs text-foreground'

export function BotWorkerQuotaFallbackHeader({
  confirmed,
  resetLabel
}: {
  confirmed: boolean
  resetLabel: string
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      className={cn(
        'flex items-center gap-2 border-b px-3 py-2',
        confirmed
          ? 'border-status-success-border bg-status-success-background'
          : 'border-status-warning-border bg-status-warning-background'
      )}
    >
      <span
        className={cn(
          'size-2 shrink-0 rounded-full',
          confirmed ? 'bg-status-success' : 'bg-status-warning'
        )}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold leading-5 text-foreground">
        {confirmed
          ? t('bots.quotaFallback.confirmedTitle', 'Redispatched and running')
          : t(
              'bots.quotaFallback.title',
              'Worker quota exhausted · Choose a fallback configuration'
            )}
      </span>
      <span
        className={cn(
          'shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium tabular-nums',
          confirmed
            ? 'bg-status-success-background text-status-success'
            : 'bg-status-warning-background text-status-warning-text'
        )}
      >
        {confirmed ? t('bots.quotaFallback.running', 'Running') : resetLabel}
      </span>
    </div>
  )
}

export function BotWorkerQuotaFallbackFooter({
  preview,
  locked,
  busy,
  confirmDisabled,
  onDismiss,
  onConfirm
}: {
  preview: string
  locked: boolean
  busy: boolean
  confirmDisabled: boolean
  onDismiss: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-3 py-2.5">
      <div className="min-w-0 text-2xs text-muted-foreground">
        {t('bots.quotaFallback.preview', 'Will dispatch to:')}{' '}
        <code className="break-all font-mono text-xs font-medium text-foreground">{preview}</code>
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        <Button type="button" variant="outline" size="xs" disabled={locked} onClick={onDismiss}>
          {t('bots.quotaFallback.cancel', 'Not now')}
        </Button>
        <Button type="button" size="xs" disabled={locked || confirmDisabled} onClick={onConfirm}>
          {busy ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
          {busy
            ? t('bots.quotaFallback.dispatching', 'Dispatching…')
            : t('bots.quotaFallback.confirm', 'Confirm and continue dispatching')}
        </Button>
      </div>
    </div>
  )
}

export function BotWorkerQuotaFallbackContext({
  block
}: {
  block: BotWorkerQuotaFallbackBlock
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col gap-1 border-b border-border bg-muted/40 px-3 py-2 text-xs">
      <div className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
        <GaugeMaxIcon className="size-3 shrink-0 text-status-warning" />
        <span className="min-w-0 truncate">
          {t('bots.quotaFallback.blockedTask', 'Blocked task: {{task}}', {
            task: block.taskTitle
          })}
        </span>
        <span className="shrink-0 text-2xs font-normal text-muted-foreground">
          {t('bots.quotaFallback.item', 'Item {{number}}', { number: block.itemNumber })}
        </span>
      </div>
      {block.itemTitle && block.itemTitle !== block.taskTitle ? (
        <p className="truncate text-2xs text-muted-foreground">{block.itemTitle}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
        <span>{t('bots.quotaFallback.originalConfig', 'Original configuration:')}</span>
        {block.agent ? <span className={PILL}>{quotaFallbackAgentLabel(block.agent)}</span> : null}
        {block.model ? <span className={PILL}>{block.model}</span> : null}
        {block.effort && block.effort !== 'default' ? (
          <span className={PILL}>{block.effort}</span>
        ) : null}
        {block.reasonDetail ? (
          <span className="text-destructive">· {block.reasonDetail}</span>
        ) : null}
      </div>
    </div>
  )
}
