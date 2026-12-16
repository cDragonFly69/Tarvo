import React from 'react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  SidebarQuotaBar,
  SidebarQuotaBarWindow,
  WeeklyQuotaStatus
} from './sidebar-account-weekly-quota'

const LABEL_KEYS: Record<SidebarQuotaBarWindow, { key: string; fallback: string }> = {
  short: { key: 'sidebar.accountQuota.shortLabel', fallback: '5h' },
  weekly: { key: 'sidebar.accountQuota.weeklyLabel', fallback: 'Wk' },
  monthly: { key: 'sidebar.accountQuota.monthlyLabel', fallback: 'Mo' }
}

function fillClass(window: SidebarQuotaBarWindow, status: WeeklyQuotaStatus): string {
  if (status === 'exhausted') {
    return 'bg-destructive'
  }
  if (status === 'low') {
    return 'bg-status-warning'
  }
  return window === 'short' ? 'bg-foreground dark:bg-foreground/90' : 'bg-muted-foreground'
}

function trackClass(status: WeeklyQuotaStatus): string {
  return status === 'exhausted'
    ? 'bg-destructive/15 dark:bg-destructive/20'
    : 'bg-foreground/10 dark:bg-white/10'
}

function percentClass(status: WeeklyQuotaStatus): string {
  if (status === 'exhausted') {
    return 'font-semibold text-destructive'
  }
  if (status === 'low') {
    return 'font-medium text-status-warning-text'
  }
  return 'text-worktree-sidebar-foreground/70'
}

export function SidebarAccountQuotaBars({
  bars
}: {
  bars: readonly SidebarQuotaBar[]
}): React.JSX.Element | null {
  const t = useTranslate()
  if (bars.length === 0) {
    return null
  }
  return (
    <span data-sidebar-quota-bars="" className="flex min-w-0 flex-col gap-1.5">
      {bars.map((bar) => {
        const label = LABEL_KEYS[bar.window]
        const width = bar.status === 'exhausted' ? 0 : bar.remainingPercent
        return (
          <span
            key={bar.window}
            data-sidebar-quota-bar={bar.window}
            data-sidebar-quota-tone={bar.status}
            className="flex min-w-0 items-center gap-1.5 text-2xs leading-tight"
          >
            <span
              data-sidebar-quota-label=""
              className="w-4 shrink-0 text-worktree-sidebar-foreground/55"
            >
              {t(label.key, label.fallback)}
            </span>
            <span
              data-sidebar-quota-track=""
              className={cn(
                'h-[5px] min-w-0 flex-1 overflow-hidden rounded-full',
                trackClass(bar.status)
              )}
            >
              <span
                data-sidebar-quota-fill=""
                className={cn(
                  'block h-full rounded-full transition-[width]',
                  fillClass(bar.window, bar.status)
                )}
                style={{ width: `${width}%` }}
              />
            </span>
            <span
              data-sidebar-quota-percent=""
              className={cn('w-8 shrink-0 text-right tabular-nums', percentClass(bar.status))}
            >
              {bar.remainingPercent}%
            </span>
          </span>
        )
      })}
    </span>
  )
}
