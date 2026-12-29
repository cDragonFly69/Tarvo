import React from 'react'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { cn } from '@/lib/class-names'
import type { Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { SidebarQuotaBar, SidebarQuotaBarWindow } from './sidebar-account-weekly-quota'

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

export function buildSidebarQuotaRingTitle(args: {
  name: string | null
  label?: string | null
  bars: readonly SidebarQuotaBar[]
  selectedBar: SidebarQuotaBar | null
  isActive: boolean
  barLabels: Record<SidebarQuotaBarWindow, string>
  now: number
  locale: string
  t: Translate
}): string {
  const { name, label, bars, selectedBar, isActive, barLabels, now, locale, t } = args
  const currentRingLine = selectedBar
    ? isActive
      ? t('sidebar.quotaCard.ringShowingActive', 'Showing: {{window}} (in use)', {
          window: barLabels[selectedBar.window]
        })
      : t('sidebar.quotaCard.ringShowingIdle', 'Showing: {{window}} (idle)', {
          window: barLabels[selectedBar.window]
        })
    : null
  return [
    label && label !== name ? `${name} · ${label}` : name,
    ...(currentRingLine ? [currentRingLine] : []),
    ...bars.map((bar) => {
      const reset = quotaRingResetTitle(bar, now, locale, t)
      return `${barLabels[bar.window]}: ${bar.remainingPercent}%${reset ? ` · ${reset}` : ''}`
    })
  ].join('\n')
}

export function SidebarQuotaRingWindowBadge({
  ringWindow,
  isActive,
  t
}: {
  ringWindow: SidebarQuotaBarWindow
  isActive: boolean
  t: Translate
}): React.JSX.Element {
  const text = isActive
    ? ringWindow === 'short'
      ? t('sidebar.quotaCard.ringBadgeActiveShort', 'In use · 5h')
      : t('sidebar.quotaCard.ringBadgeActive', 'In use')
    : ringWindow === 'weekly'
      ? t('sidebar.quotaCard.ringBadgeIdleWeekly', 'Idle · Weekly')
      : ringWindow === 'monthly'
        ? t('sidebar.quotaCard.ringBadgeIdleMonthly', 'Idle · Monthly')
        : t('sidebar.quotaCard.ringBadgeIdleShort', 'Idle · 5h')
  return (
    <span
      data-sidebar-quota-ring-window={ringWindow}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-medium',
        isActive
          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
          : 'bg-foreground/[0.06] text-worktree-sidebar-foreground/65 dark:bg-white/[0.08]'
      )}
    >
      {isActive && <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />}
      {text}
    </span>
  )
}

export function SidebarQuotaRingButton({
  provider,
  unmeteredAgent,
  name,
  label,
  bars,
  selectedBar,
  isActive,
  percent,
  showRing,
  expanded,
  stacked = false,
  barLabels,
  now,
  locale,
  t,
  onMouseEnter,
  onMouseLeave,
  onClick
}: {
  provider: ProviderRateLimits['provider'] | undefined
  unmeteredAgent: TerminalAgent | null | undefined
  name: string | null
  label?: string | null
  bars: readonly SidebarQuotaBar[]
  selectedBar: SidebarQuotaBar | null
  isActive: boolean
  percent: number | null
  showRing: boolean
  expanded: boolean
  stacked?: boolean
  barLabels: Record<SidebarQuotaBarWindow, string>
  now: number
  locale: string
  t: Translate
  onMouseEnter: () => void
  onMouseLeave: () => void
  onClick: () => void
}): React.JSX.Element {
  const title = buildSidebarQuotaRingTitle({
    name,
    label,
    bars,
    selectedBar,
    isActive,
    barLabels,
    now,
    locale,
    t
  })
  return (
    <button
      type="button"
      data-sidebar-account-switcher={provider ?? unmeteredAgent}
      data-quota-window={selectedBar?.window}
      data-quota-provider-active={isActive ? 'true' : undefined}
      data-critical={(percent !== null && percent < SIDEBAR_QUOTA_CRITICAL_PERCENT) || undefined}
      title={title}
      aria-label={percent === null ? title : `${name} · ${percent}%`}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      style={{ color: percent === null ? undefined : sidebarQuotaRingColor(percent) }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      className={cn(
        'group/ring relative inline-flex size-6 shrink-0 items-center justify-center rounded-full align-middle transition-[margin,transform,color,box-shadow] duration-200 ease-out focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-ring',
        stacked &&
          'bg-worktree-sidebar ring-2 ring-worktree-sidebar hover:z-20 dark:ring-worktree-sidebar'
      )}
    >
      <span className="relative block size-full transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/ring:-translate-y-px group-hover/ring:scale-[1.12] group-active/ring:scale-[0.94]!">
        {showRing && <QuotaMicroRing percent={percent} />}
        <span
          data-sidebar-quota-ring-icon=""
          className="pointer-events-none absolute inset-0 flex items-center justify-center text-worktree-sidebar-foreground"
        >
          {provider ? (
            <ProviderIcon
              provider={provider}
              size={SIDEBAR_QUOTA_RING_ICON_SIZE}
              className="block shrink-0"
            />
          ) : (
            <AgentIcon
              agent={unmeteredAgent ?? undefined}
              size={SIDEBAR_QUOTA_RING_ICON_SIZE}
              className="block shrink-0"
            />
          )}
        </span>
      </span>
    </button>
  )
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
          className="transition-[stroke-width,stroke-dashoffset,stroke] duration-300 ease-out group-hover/ring:[stroke-width:2.2px]"
        />
      )}
    </svg>
  )
}
