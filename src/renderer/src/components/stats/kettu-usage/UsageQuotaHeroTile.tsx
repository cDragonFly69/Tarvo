import React, { useState } from 'react'
import { ArrowRight, Gauge } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { MiniMaxIcon, OpenCodeGoIcon } from '@/components/status-bar/accounts/provider-icons'
import {
  formatLocalizedResetDuration,
  formatResetsInCaption
} from '@/components/status-bar/usage/usage-reset-caption'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { remainingPercent, type UsageLimitProviderGroup } from '../t3-code/usage-limits'

export function QuotaProviderGlyph({
  id
}: {
  id: UsageLimitProviderGroup['id']
}): React.JSX.Element {
  if (id === 'minimax') {
    return <MiniMaxIcon size={15} />
  }
  if (id === 'opencode-go') {
    return <OpenCodeGoIcon size={15} />
  }
  return <AgentIcon agent={id} size={15} />
}

function QuotaRing({
  group,
  active,
  dimmed,
  onHover
}: {
  group: UsageLimitProviderGroup
  active: boolean
  dimmed: boolean
  onHover: (id: string | null) => void
}): React.JSX.Element {
  const tightest = group.windows.reduce<number>(
    (min, win) => Math.min(min, remainingPercent(win)),
    100
  )
  const radius = 18
  const circ = 2 * Math.PI * radius
  const strokeDashoffset = circ * (1 - Math.max(0, Math.min(100, tightest)) / 100)
  const ringColor =
    tightest <= 5 ? 'var(--kettu-bad)' : tightest <= 20 ? 'var(--kettu-warn)' : group.color

  return (
    <span
      className="flex w-12 flex-col items-center gap-1 py-1 transition-opacity"
      style={{ opacity: dimmed ? 0.35 : 1 }}
      onPointerEnter={() => onHover(group.id)}
      onPointerLeave={() => onHover(null)}
    >
      <span className="relative grid size-10 place-items-center">
        <svg viewBox="0 0 44 44" className="size-10 -rotate-90" aria-hidden="true">
          <circle
            cx="22"
            cy="22"
            r={radius}
            fill="none"
            stroke="var(--kettu-track)"
            strokeWidth="3.5"
          />
          <circle
            cx="22"
            cy="22"
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={strokeDashoffset}
          />
        </svg>
        <span className="absolute inset-0 grid place-items-center">
          <QuotaProviderGlyph id={group.id} />
        </span>
      </span>
      <b
        className="text-[11px] font-medium tabular-nums"
        style={{ color: active ? 'var(--foreground)' : 'var(--muted-foreground)' }}
      >
        {tightest}%
      </b>
    </span>
  )
}

export function UsageQuotaHeroTile({
  selected,
  quotaGroups,
  now,
  onSelect
}: {
  selected: boolean
  quotaGroups: readonly UsageLimitProviderGroup[]
  now: number
  onSelect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [hoverQuotaId, setHoverQuotaId] = useState<string | null>(null)

  const allWindows = quotaGroups.flatMap((g) =>
    g.windows.map((w) => ({ group: g, win: w, left: remainingPercent(w) }))
  )
  const exhaustedCount = allWindows.filter((entry) => entry.left <= 0).length
  const tightestWindow = allWindows.reduce<(typeof allWindows)[number] | null>(
    (best, item) => (!best || item.left < best.left ? item : best),
    null
  )
  const nextResetAt = allWindows.reduce<number | null>((soonest, item) => {
    if (item.win.resetsAt == null || item.win.resetsAt <= now) {
      return soonest
    }
    return soonest === null || item.win.resetsAt < soonest ? item.win.resetsAt : soonest
  }, null)
  const nextResetLabel =
    nextResetAt !== null ? formatLocalizedResetDuration(nextResetAt, now, locale) : null

  const visibleRings = quotaGroups.slice(0, 4)
  const overflowCount = Math.max(0, quotaGroups.length - visibleRings.length)
  const hoveredGroup = quotaGroups.find((g) => g.id === hoverQuotaId) ?? null

  return (
    <button
      type="button"
      role="tab"
      data-kettu-usage-tab="quota"
      aria-selected={selected}
      onClick={onSelect}
      className="tavro-u-tile cursor-pointer"
    >
      {hoveredGroup ? (
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
            <QuotaProviderGlyph id={hoveredGroup.id} />
            <span className="truncate">{hoveredGroup.label}</span>
            {hoveredGroup.plan ? (
              <span className="text-xs font-normal text-muted-foreground">{hoveredGroup.plan}</span>
            ) : null}
          </span>
          <div className="mt-2 grid grid-cols-[auto_auto_1fr] gap-x-2.5 gap-y-0.5 text-xs tabular-nums">
            {hoveredGroup.windows.slice(0, 3).map((win) => (
              <React.Fragment key={win.id}>
                <span className="text-muted-foreground">{win.label}</span>
                <b className="font-medium text-foreground">{remainingPercent(win)}%</b>
                <span className="truncate text-muted-foreground">
                  {win.resetsAt != null
                    ? (formatResetsInCaption(win.resetsAt, now, locale, t) ?? '')
                    : ''}
                </span>
              </React.Fragment>
            ))}
          </div>
        </span>
      ) : (
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
            <Gauge className="size-3.5 shrink-0" aria-hidden="true" />
            <span className={selected ? 'text-foreground' : undefined}>
              {t('kettuUsage.quota.title', 'Plan limits')}
            </span>
            {!selected ? <ArrowRight className="size-3.5 opacity-60" aria-hidden="true" /> : null}
          </span>
          <span className="mt-auto flex items-baseline gap-1.5 overflow-hidden whitespace-nowrap tabular-nums">
            {quotaGroups.length === 0 ? (
              <span className="text-lg font-medium text-muted-foreground">
                {t('kettuUsage.quota.none', 'No subscription plans')}
              </span>
            ) : exhaustedCount > 0 ? (
              <>
                <span
                  className="text-[28px] leading-8 font-semibold"
                  style={{ color: 'var(--kettu-bad)' }}
                >
                  {exhaustedCount}
                </span>
                <em className="text-[13px] not-italic text-muted-foreground">
                  {t('kettuUsage.quota.reachedUnit', 'windows reached limit')}
                </em>
              </>
            ) : (
              <span className="text-2xl leading-8 font-semibold text-foreground">
                {t('kettuUsage.quota.ok', 'Headroom left')}
              </span>
            )}
          </span>
          <span className="mt-1.5 truncate text-xs text-muted-foreground tabular-nums">
            {quotaGroups.length === 0 ? (
              t('kettuUsage.quota.noneFoot', 'Subscription accounts appear here')
            ) : (
              <>
                {tightestWindow ? (
                  <>
                    {t('kettuUsage.quota.tightestLeft', 'Tightest window')}{' '}
                    <b className="font-medium text-foreground">{tightestWindow.left}%</b>
                  </>
                ) : (
                  t('kettuUsage.quota.connectedAccounts', '{{count}} connected plans', {
                    count: quotaGroups.length
                  })
                )}
                {nextResetLabel ? (
                  <>
                    {' · '}
                    <b className="font-medium text-foreground">{nextResetLabel}</b>{' '}
                    {t('kettuUsage.quota.nextResetSuffix', 'until reset')}
                  </>
                ) : null}
              </>
            )}
          </span>
        </span>
      )}
      <span className="flex items-center self-center" aria-hidden="true">
        {visibleRings.length === 0 ? (
          <span className="size-10 rounded-full border border-dashed border-border" />
        ) : (
          <span className="flex items-center">
            {visibleRings.map((group) => (
              <QuotaRing
                key={group.id}
                group={group}
                active={hoverQuotaId === group.id}
                dimmed={hoverQuotaId !== null && hoverQuotaId !== group.id}
                onHover={setHoverQuotaId}
              />
            ))}
            {overflowCount > 0 ? (
              <span className="flex w-11 flex-col items-center gap-1 py-1">
                <span className="grid size-10 place-items-center rounded-full border border-border text-xs font-medium text-muted-foreground">
                  +{overflowCount}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {t('kettuUsage.quota.more', 'More')}
                </span>
              </span>
            ) : null}
          </span>
        )}
      </span>
    </button>
  )
}
