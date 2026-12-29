import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { WorkerMentionStatus } from '../../../../shared/bots/bot-worker-mention'

const STATUS_STYLES: Record<WorkerMentionStatus, string> = {
  working: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  idle: 'border-amber-500/40 bg-amber-500/12 text-amber-600 dark:text-amber-400',
  closed: 'border-border bg-muted/60 text-muted-foreground'
}

/** Colored status tag for an `@` worker row: working green, idle amber, closed gray. */
export function WorkerMentionStatusBadge({
  status
}: {
  status: WorkerMentionStatus
}): React.JSX.Element {
  const t = useTranslate()
  const label =
    status === 'working'
      ? t('components.native-chat.status.timelineWorking', 'Thinking')
      : status === 'idle'
        ? t('components.native-chat.workerDock.idle', 'Idle')
        : t('bots.items.group.closed', 'Closed')
  return (
    <span
      data-worker-mention-status={status}
      title={label}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-2xs font-medium leading-none',
        STATUS_STYLES[status]
      )}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      {label}
    </span>
  )
}
