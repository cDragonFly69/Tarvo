import { useTranslate } from '@/i18n/use-translate'
import {
  botItemWorkerStopReason,
  type BotItemActivityEntry
} from '../../../../../shared/bots/bot-item-activity'
export function BotItemWorkerEvent({
  entry,
  itemTitle
}: {
  itemTitle: string
  entry: Extract<BotItemActivityEntry, { kind: 'worker' }>
}): React.JSX.Element {
  const t = useTranslate()
  const title =
    entry.link.title === itemTitle ? null : (
      <b className="font-medium text-foreground">{entry.link.title ?? entry.link.ref}</b>
    )
  if (entry.phase === 'started') {
    return (
      <>
        {title
          ? t('bots.items.activity.workerStarted', 'Worker started:')
          : t('bots.items.activity.started', 'Worker started')}{' '}
        {title}
      </>
    )
  }
  const failed = entry.link.state === 'failed' || entry.link.state === 'stopped'
  const reason = botItemWorkerStopReason(entry.link)
  return (
    <>
      {!title
        ? failed
          ? t('bots.items.activity.stopped', 'Worker stopped')
          : t('bots.items.activity.finished', 'Worker finished')
        : failed
          ? t('bots.items.activity.workerFailed', 'Worker stopped:')
          : t('bots.items.activity.workerFinished', 'Worker finished:')}{' '}
      {title}
      {reason ? ` - ${reason}` : null}
      {entry.link.report ? <span className="block">{entry.link.report.subject}</span> : null}
    </>
  )
}
