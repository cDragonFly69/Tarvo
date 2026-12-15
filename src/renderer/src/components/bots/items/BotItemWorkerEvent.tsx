import { useTranslate } from '@/i18n/use-translate'
import { WorkerIdentityLabel } from '@/components/worker-identity/WorkerIdentityLabel'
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
  const identityProps = {
    agent: entry.link.agent,
    routeProviderId: entry.link.routeProviderId,
    model: entry.link.model,
    effort: entry.link.effort,
    startedAt: entry.link.startedAt ?? entry.at,
    settledAt: entry.phase === 'finished' ? entry.link.settledAt : null,
    live:
      entry.phase === 'started' &&
      (entry.link.state === 'working' || entry.link.state === 'unknown'),
    workspaceId: entry.link.worktreeId ?? null,
    task: entry.link.title ?? entry.link.ref
  }
  if (entry.phase === 'started') {
    return (
      <>
        {title
          ? t('bots.items.activity.workerStarted', 'Worker started:')
          : t('bots.items.activity.started', 'Worker started')}{' '}
        {title}
        <WorkerIdentityLabel {...identityProps} className="ml-1.5 max-w-full align-middle" />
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
      <WorkerIdentityLabel {...identityProps} className="ml-1.5 max-w-full align-middle" />
      {reason ? ` - ${reason}` : null}
      {entry.link.report ? <span className="block">{entry.link.report.subject}</span> : null}
    </>
  )
}
