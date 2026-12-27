import React from 'react'
import type { Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import type { SidebarQuotaBar } from './sidebar-account-weekly-quota'

export const SIDEBAR_QUOTA_RING_SIZE = 24
export const SIDEBAR_QUOTA_RING_ICON_SIZE = 14
const SIDEBAR_QUOTA_RING_CENTER = SIDEBAR_QUOTA_RING_SIZE / 2
const SIDEBAR_QUOTA_RING_RADIUS = 10.75
const SIDEBAR_QUOTA_RING_STROKE_WIDTH = 1.8

export const SIDEBAR_QUOTA_CRITICAL_PERCENT = 20
const SIDEBAR_QUOTA_LOW_PERCENT = 50

const clockOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
}
const datedOptions: Intl.DateTimeFormatOptions = { ...clockOptions, month: 'short', day: 'numeric' }

export function quotaRingResetTitle(
  bar: SidebarQuotaBar,
  now: number,
  locale: string,
  t: Translate
): string | null {
  const at = bar.resetsAt
  if (at == null || at <= now) {
    return null
  }
  const today =
    bar.window === 'short' && new Date(at).toDateString() === new Date(now).toDateString()
  const time = uiDateTimeFormat(today ? clockOptions : datedOptions, locale).format(at)
  return today
    ? t('sidebar.quotaCard.today', 'Resets at {{time}}', { time })
    : t('sidebar.quotaCard.dated', 'Resets {{time}}', { time })
}

export function sidebarQuotaRingColor(percent: number): string {
  if (percent < SIDEBAR_QUOTA_CRITICAL_PERCENT) {
    return '#EF4444'
  }
  if (percent <= SIDEBAR_QUOTA_LOW_PERCENT) {
    return '#F59E0B'
  }
  return '#10B981'
}

export function QuotaMicroRing({ percent }: { percent: number | null }): React.JSX.Element {
  return (
    <svg
      data-sidebar-quota-ring=""
      viewBox={`0 0 ${SIDEBAR_QUOTA_RING_SIZE} ${SIDEBAR_QUOTA_RING_SIZE}`}
      width={SIDEBAR_QUOTA_RING_SIZE}
      height={SIDEBAR_QUOTA_RING_SIZE}
      shapeRendering="geometricPrecision"
      aria-hidden
      className="pointer-events-none absolute inset-0 block shrink-0 -rotate-90"
      fill="none"
      strokeWidth={SIDEBAR_QUOTA_RING_STROKE_WIDTH}
    >
      <circle
        cx={SIDEBAR_QUOTA_RING_CENTER}
        cy={SIDEBAR_QUOTA_RING_CENTER}
        r={SIDEBAR_QUOTA_RING_RADIUS}
        className="stroke-slate-200 dark:stroke-white/[0.14]"
      />
      {percent !== null && (
        <circle
          cx={SIDEBAR_QUOTA_RING_CENTER}
          cy={SIDEBAR_QUOTA_RING_CENTER}
          r={SIDEBAR_QUOTA_RING_RADIUS}
          pathLength={100}
          stroke="currentColor"
          strokeLinecap="round"
          strokeDasharray={100}
          strokeDashoffset={100 - percent}
          className="transition-[stroke-width,stroke-dashoffset] duration-200 ease-out group-hover/ring:[stroke-width:2.2px]"
        />
      )}
    </svg>
  )
}
