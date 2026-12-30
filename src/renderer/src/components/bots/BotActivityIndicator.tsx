import React from 'react'
import { Loader2 } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { WorktreeStatus } from '../../../../shared/worktree/row-display/worktree-status-rollup'

export type BotRowActivity = {
  ownStatus: WorktreeStatus
  attention: boolean
  unread: boolean
  activeWorkerCount: number
}

export type BotRowStatusMark = 'working' | 'needs-you' | 'unread' | null

/** What the right edge of a minimal Bot row shows. Own work outranks unread and attention. */
export function resolveBotRowStatusMark(activity: {
  ownStatus: WorktreeStatus
  attention: boolean
  unread: boolean
  rolledStatus?: WorktreeStatus
}): BotRowStatusMark {
  if (activity.ownStatus === 'working' || activity.ownStatus === 'monitoring') {
    return 'working'
  }
  if (activity.attention || activity.rolledStatus === 'failed') {
    return 'needs-you'
  }
  return activity.unread ? 'unread' : null
}

/** Status cluster at the right edge of a Bot row: worker badge, then the bot's own status mark. */
export function BotActivityIndicator({
  ownStatus,
  attention,
  unread,
  activeWorkerCount,
  rolledStatus
}: BotRowActivity & { rolledStatus?: WorktreeStatus }): React.JSX.Element | null {
  const t = useTranslate()
  const workerCount = Math.max(0, activeWorkerCount)
  const statusMark = resolveBotRowStatusMark({ ownStatus, attention, unread, rolledStatus })
  if (workerCount === 0 && statusMark === null) {
    return null
  }
  const workingLabel = t('bots.sidebar.botWorking', 'Tbot is working')
  const workerLabel = t('bots.sidebar.activeWorkers', 'Active worker chats: {{count}}', {
    count: workerCount
  })
  const needsYouLabel = t('sidebar.cardSlot.needsYou', 'Needs you')
  const unreadLabel = t('bots.chats.unread', 'Unread')
  return (
    <span data-bot-activity-cluster="" className="flex shrink-0 items-center gap-1.5">
      {workerCount > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              data-bot-worker-badge=""
              role="img"
              aria-label={workerLabel}
              className="inline-flex h-4 shrink-0 items-center gap-1 text-2xs text-muted-foreground tabular-nums"
            >
              <span data-bot-worker-count="">{workerCount}</span>
              {t('sidebar.activityFilter.active', 'Active')}
            </span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            {workerLabel}
          </TooltipContent>
        </Tooltip>
      ) : null}
      {statusMark === 'working' ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              data-bot-activity-spinner=""
              role="img"
              aria-label={workingLabel}
              className="flex size-3 shrink-0 items-center justify-center text-sky-500"
            >
              <Loader2
                className="size-3 motion-safe:animate-spin"
                strokeWidth={2.25}
                aria-hidden="true"
              />
            </span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            {workingLabel}
          </TooltipContent>
        </Tooltip>
      ) : statusMark ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              data-sidebar-bot-status-dot={statusMark}
              role="img"
              aria-label={statusMark === 'needs-you' ? needsYouLabel : unreadLabel}
              className="size-2 shrink-0 rounded-full bg-sky-500"
            />
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            {statusMark === 'needs-you' ? needsYouLabel : unreadLabel}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </span>
  )
}
