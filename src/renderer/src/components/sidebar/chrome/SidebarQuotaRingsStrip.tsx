import React, { useCallback } from 'react'
import type { Translate } from '@/i18n/use-translate'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { SidebarQuotaRingButton } from './SidebarQuotaMicroRing'
import type { SidebarQuotaBar, SidebarQuotaBarWindow } from './sidebar-account-weekly-quota'

/** Beside the settings icon, more than this would squeeze the account name. */
const MAX_VISIBLE_RINGS = 3

export type SidebarQuotaRingItem<P extends string = string> = {
  provider: P | undefined
  bars: readonly SidebarQuotaBar[]
  selectedBar: SidebarQuotaBar | null
  isActive: boolean
  percent: number | null
  label: string | null | undefined
}

export function buildSidebarQuotaOverflowTitle<P extends string>(
  items: readonly SidebarQuotaRingItem<P>[],
  getName: (provider: P) => string,
  fallbackName: string | null
): string {
  return items
    .map((item) => {
      const name = item.provider ? getName(item.provider) : fallbackName
      return item.percent !== null ? `${name} · ${item.percent}%` : (name ?? '')
    })
    .filter(Boolean)
    .join('\n')
}

export function SidebarQuotaOverflowButton({
  count,
  title,
  expanded,
  t,
  onMouseEnter,
  onMouseLeave,
  onClick
}: {
  count: number
  title: string
  expanded: boolean
  t: Translate
  onMouseEnter: () => void
  onMouseLeave: () => void
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-sidebar-quota-overflow=""
      title={title}
      aria-label={t('sidebar.quotaCard.moreAccounts', 'More accounts ({{count}})', { count })}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border border-worktree-sidebar-border/70 bg-worktree-sidebar-foreground/[0.06] px-1.5 text-[11px] font-medium tabular-nums text-worktree-sidebar-foreground/80 transition-colors hover:bg-worktree-sidebar-foreground/[0.12] hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      +{count}
    </button>
  )
}

export function SidebarQuotaRingsStrip<P extends string>({
  anchorRef,
  rings,
  agentLabel,
  getProviderName,
  unmeteredAgent,
  sessionProvider,
  isPopoverOpen,
  focus,
  barLabels,
  now,
  locale,
  t,
  onRingEnter,
  onRingLeave,
  onRingClick,
  ref
}: {
  anchorRef: React.RefObject<HTMLDivElement | null>
  ref?: React.Ref<HTMLDivElement>
  rings: readonly SidebarQuotaRingItem<P>[]
  agentLabel: string | null
  getProviderName: (provider: P) => string
  unmeteredAgent: TerminalAgent | null | undefined
  sessionProvider: P | undefined
  isPopoverOpen: boolean
  focus: P | undefined
  barLabels: Record<SidebarQuotaBarWindow, string>
  now: number
  locale: string
  t: Translate
  onRingEnter: (provider: P | undefined) => void
  onRingLeave: () => void
  onRingClick: (provider: P | undefined) => void
}): React.JSX.Element {
  // The +N pill takes a ring's place, so the strip never outgrows the maximum.
  const visibleCount = rings.length > MAX_VISIBLE_RINGS ? MAX_VISIBLE_RINGS - 1 : rings.length
  const visibleRings = rings.slice(0, visibleCount)
  const overflowRings = rings.slice(visibleCount)
  const overflowTitle = buildSidebarQuotaOverflowTitle(overflowRings, getProviderName, agentLabel)
  const setStripRef = useCallback(
    (node: HTMLDivElement | null) => {
      anchorRef.current = node
      if (typeof ref === 'function') {
        ref(node)
      } else if (ref) {
        ref.current = node
      }
    },
    [anchorRef, ref]
  )
  return (
    <div
      ref={setStripRef}
      className="sidebar-quota-rings flex shrink-0 flex-nowrap items-center gap-0.5"
    >
      {visibleRings.map(({ provider, label, bars, selectedBar, isActive, percent }) => (
        <SidebarQuotaRingButton
          key={provider ?? unmeteredAgent}
          provider={provider as ProviderRateLimits['provider'] | undefined}
          unmeteredAgent={unmeteredAgent}
          name={provider ? getProviderName(provider) : agentLabel}
          label={label}
          bars={bars}
          selectedBar={selectedBar}
          isActive={isActive}
          percent={percent}
          showRing={percent !== null || Boolean(sessionProvider || unmeteredAgent)}
          expanded={isPopoverOpen && focus === provider}
          barLabels={barLabels}
          now={now}
          locale={locale}
          t={t}
          onMouseEnter={() => onRingEnter(provider)}
          onMouseLeave={onRingLeave}
          onClick={() => onRingClick(provider)}
        />
      ))}
      {overflowRings.length > 0 && (
        <SidebarQuotaOverflowButton
          count={overflowRings.length}
          title={overflowTitle}
          expanded={isPopoverOpen}
          t={t}
          onMouseEnter={() => onRingEnter(overflowRings[0]?.provider)}
          onMouseLeave={onRingLeave}
          onClick={() => onRingClick(overflowRings[0]?.provider)}
        />
      )}
    </div>
  )
}
