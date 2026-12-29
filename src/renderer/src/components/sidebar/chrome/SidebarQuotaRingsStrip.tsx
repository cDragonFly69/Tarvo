import React, { useCallback, useEffect, useState } from 'react'
import { cn } from '@/lib/class-names'
import type { Translate } from '@/i18n/use-translate'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { SIDEBAR_QUOTA_RING_SIZE, SidebarQuotaRingButton } from './SidebarQuotaMicroRing'
import type { SidebarQuotaBar, SidebarQuotaBarWindow } from './sidebar-account-weekly-quota'

const SIDEBAR_QUOTA_RING_STEP_PX = SIDEBAR_QUOTA_RING_SIZE + 4
const SIDEBAR_QUOTA_RING_STACKED_STEP_PX = SIDEBAR_QUOTA_RING_SIZE - 8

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

export function useSidebarRingContainerWidth(ref: React.RefObject<HTMLDivElement | null>): number {
  const [availableWidth, setAvailableWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') {
      return
    }
    const updateWidth = (): void => {
      const style = getComputedStyle(el)
      const paddingX =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
      const next = Math.max(0, Math.round(el.getBoundingClientRect().width - paddingX))
      setAvailableWidth((prev) => (prev === next ? prev : next))
    }
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return availableWidth
}

export function partitionSidebarQuotaRings<T>(
  rings: readonly T[],
  availableWidth: number,
  stacked = false
): { visible: readonly T[]; overflow: readonly T[] } {
  const stepPx = stacked ? SIDEBAR_QUOTA_RING_STACKED_STEP_PX : SIDEBAR_QUOTA_RING_STEP_PX
  const totalRingWidth =
    rings.length <= 1
      ? rings.length * SIDEBAR_QUOTA_RING_SIZE
      : SIDEBAR_QUOTA_RING_SIZE + (rings.length - 1) * stepPx
  const maxVisible =
    availableWidth > 0 && totalRingWidth > availableWidth
      ? Math.max(1, Math.floor((availableWidth - SIDEBAR_QUOTA_RING_SIZE) / stepPx))
      : rings.length
  return {
    visible: rings.slice(0, maxVisible),
    overflow: rings.slice(maxVisible)
  }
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
  stacked = false,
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
  stacked?: boolean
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
  const availableWidth = useSidebarRingContainerWidth(anchorRef)
  const { visible: visibleRings, overflow: overflowRings } = partitionSidebarQuotaRings(
    rings,
    availableWidth,
    stacked
  )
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
      data-sidebar-quota-stacked={stacked ? 'true' : 'false'}
      className={cn(
        'sidebar-quota-rings flex min-w-0 flex-1 flex-nowrap items-center justify-start overflow-x-clip overflow-y-visible py-1 -my-1 pl-1 -ml-1 transition-[gap] duration-200 ease-out',
        stacked ? '-space-x-2' : 'gap-1'
      )}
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
          stacked={stacked}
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
