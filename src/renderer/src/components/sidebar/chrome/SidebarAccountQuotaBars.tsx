import React from 'react'
import { cn } from '@/lib/class-names'
import { formatLocalizedResetDuration } from '@/components/status-bar/usage/usage-reset-caption'
import type {
  SidebarQuotaBar,
  SidebarQuotaBarWindow,
  WeeklyQuotaStatus
} from './sidebar-account-weekly-quota'

const labels: Record<SidebarQuotaBarWindow, string> = {
  short: '5h limit',
  weekly: 'Weekly limit',
  monthly: 'Monthly limit'
}
const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
function resetLabel(bar: SidebarQuotaBar, now: number) {
  const at = bar.resetsAt
  const duration = formatLocalizedResetDuration(at, now, 'en')
  if (!duration || at == null) {
    return null
  }
  const today =
    bar.window === 'short' && new Date(at).toDateString() === new Date(now).toDateString()
  const prefix = today ? 'Resets at ' : 'Resets '
  const countdown = `Resets in ${duration}`
  return (
    <span className="min-w-0 truncate text-worktree-sidebar-foreground/60" title={countdown}>
      <span className="@[238px]:inline hidden">{prefix}</span>
      {today ? time.format(at) : `${date.format(at)}, ${time.format(at)}`}
    </span>
  )
}

const CRITICAL_REMAINING = 2
const WARNING_REMAINING = 10

export function quotaFillClass(percent: number | null, secondary = false): string {
  if (percent === null) {
    return 'bg-muted-foreground/40'
  }
  if (percent <= CRITICAL_REMAINING) {
    return 'bg-destructive/65'
  }
  if (percent <= WARNING_REMAINING) {
    return 'bg-status-warning'
  }
  return secondary ? 'bg-muted-foreground' : 'bg-foreground dark:bg-foreground/90'
}

function trackClass(status: WeeklyQuotaStatus): string {
  return status === 'exhausted'
    ? 'bg-destructive/15 dark:bg-destructive/20'
    : 'bg-foreground/10 dark:bg-white/10'
}

function percentClass(percent: number): string {
  if (percent <= CRITICAL_REMAINING) {
    return 'font-semibold text-destructive'
  }
  if (percent <= WARNING_REMAINING) {
    return 'font-medium text-status-warning-text'
  }
  return 'text-worktree-sidebar-foreground/70'
}

export function SidebarAccountQuotaBars({
  bars,
  now
}: {
  now: number
  bars: readonly SidebarQuotaBar[]
}): React.JSX.Element | null {
  if (bars.length === 0) {
    return null
  }
  return (
    <span data-sidebar-quota-bars="" className="flex min-w-0 flex-1 flex-col gap-1.5">
      {bars.map((bar) => {
        const width = bar.status === 'exhausted' ? 0 : bar.remainingPercent
        return (
          <span
            key={bar.window}
            data-sidebar-quota-bar={bar.window}
            data-sidebar-quota-tone={bar.status}
            className="flex min-w-0 flex-col gap-1 text-xs leading-4"
          >
            <span className="flex items-center gap-1.5 tabular-nums">
              <span
                data-sidebar-quota-label=""
                className="shrink-0 text-worktree-sidebar-foreground/80"
              >
                {labels[bar.window]}
              </span>
              {resetLabel(bar, now)}
              <span
                data-sidebar-quota-percent=""
                className={cn('ml-auto shrink-0', percentClass(bar.remainingPercent))}
              >
                {bar.remainingPercent}%
              </span>
            </span>
            <span
              data-sidebar-quota-track=""
              className={cn('h-1 w-full overflow-hidden rounded-full', trackClass(bar.status))}
            >
              <span
                data-sidebar-quota-fill=""
                className={cn(
                  'block h-full rounded-full transition-[width]',
                  quotaFillClass(bar.remainingPercent, true)
                )}
                style={{ width: `${width}%` }}
              />
            </span>
          </span>
        )
      })}
    </span>
  )
}
