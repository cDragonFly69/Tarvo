import React from 'react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'
import type {
  SidebarQuotaBar,
  SidebarQuotaBarWindow,
  WeeklyQuotaStatus
} from './sidebar-account-weekly-quota'

const clockOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
}
const datedOptions: Intl.DateTimeFormatOptions = { ...clockOptions, month: 'short', day: 'numeric' }

function resetLabel(bar: SidebarQuotaBar, now: number, locale: string, t: Translate) {
  const at = bar.resetsAt
  if (at == null || at <= now) {
    return null
  }
  const countdown = formatResetsInCaption(at, now, locale, t)
  if (!countdown) {
    return null
  }
  const today =
    bar.window === 'short' && new Date(at).toDateString() === new Date(now).toDateString()
  const time = uiDateTimeFormat(today ? clockOptions : datedOptions, locale).format(at)
  const label = today
    ? t('sidebar.quotaCard.today', 'Resets at {{time}}', { time })
    : t('sidebar.quotaCard.dated', 'Resets {{time}}', { time })
  return (
    <span className="min-w-0 truncate text-worktree-sidebar-foreground/60" title={countdown}>
      <span className="@[238px]:inline hidden">{label}</span>
      <span className="@[238px]:hidden">{time}</span>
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
  const t = useTranslate()
  const locale = useIntlLocale()
  const labels: Record<SidebarQuotaBarWindow, string> = {
    short: t('sidebar.quotaCard.short', '5h limit'),
    weekly: t('sidebar.quotaCard.weekly', 'Weekly limit'),
    monthly: t('sidebar.quotaCard.monthly', 'Monthly limit')
  }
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
              {resetLabel(bar, now, locale, t)}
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
