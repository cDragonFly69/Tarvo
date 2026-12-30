import React, { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Toggle, ToggleGroup } from '../t3-code/UsageToggleGroup'
import type { UsageProviderId } from '../usage-overview-types'
import { KETTU_PROVIDER_ORDER, formatCompactNumber, formatShortUsd } from './kettu-usage-palette'
import type { KettuBreakdownGroup, KettuBreakdownItem, KettuUsageMetric } from './kettu-usage-types'

function isKettuBreakdownGroup(value: string | undefined): value is KettuBreakdownGroup {
  return value === 'model' || value === 'billing' || value === 'agent' || value === 'type'
}

const GROUP_PILL =
  'h-6 rounded-md px-2 text-[11.5px] font-medium data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs sm:text-[11.5px]'

function DonutChart({
  items,
  activeKey,
  onHover
}: {
  items: readonly KettuBreakdownItem[]
  activeKey: string | null
  onHover: (key: string | null) => void
}): React.JSX.Element {
  const size = 84
  const stroke = 11
  const radius = size / 2 - stroke / 2
  const circ = 2 * Math.PI * radius
  const total = items.reduce((sum, item) => sum + item.tokens, 0)
  let offset = 0

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="shrink-0"
      aria-hidden="true"
      onPointerLeave={() => onHover(null)}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="var(--kettu-track)"
        strokeWidth={stroke}
      />
      {total > 0
        ? items.map((item) => {
            const seg = (item.tokens / total) * circ
            const gap = items.length > 1 && seg > 3 ? 1.8 : 0
            const dashOffset = -offset
            offset += seg
            return seg > 0 ? (
              <circle
                key={item.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={stroke}
                strokeDasharray={`${Math.max(seg - gap, 0.6)} ${circ}`}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
                style={{
                  opacity: activeKey !== null && activeKey !== item.key ? 0.3 : 1,
                  transition: 'opacity 120ms ease'
                }}
                onPointerEnter={() => onHover(item.key)}
              />
            ) : null
          })
        : null}
    </svg>
  )
}

export function UsageBreakdownCard({
  breakdown,
  metric,
  selectedModel,
  selectedBillingKey,
  selectedAgent,
  onDrillModel,
  onDrillBilling,
  onDrillAgent
}: {
  breakdown: Record<KettuBreakdownGroup, KettuBreakdownItem[]>
  metric: KettuUsageMetric
  selectedModel: string | null
  selectedBillingKey: string
  selectedAgent: UsageProviderId | 'all'
  onDrillModel: (model: string | null) => void
  onDrillBilling: (entityKey: string) => void
  onDrillAgent: (agent: UsageProviderId | 'all') => void
}): React.JSX.Element {
  const t = useTranslate()
  const [group, setGroup] = useState<KettuBreakdownGroup>('model')
  const [expanded, setExpanded] = useState(false)
  const [hoverKey, setHoverKey] = useState<string | null>(null)

  const rawItems = breakdown[group]
  const displayItems = useMemo(() => {
    if (group !== 'type') {
      return rawItems
    }
    const typeNames: Record<string, string> = {
      cacheRead: t('kettuUsage.parts.cacheRead', 'Cache read'),
      cacheWrite: t('kettuUsage.parts.cacheWrite', 'Cache write'),
      input: t('kettuUsage.parts.input', 'Input'),
      output: t('kettuUsage.parts.output', 'Output')
    }
    return rawItems.map((item) => ({ ...item, label: typeNames[item.key] ?? item.label }))
  }, [group, rawItems, t])

  const canExpand = displayItems.length > 5
  const visibleItems = expanded || !canExpand ? displayItems : displayItems.slice(0, 5)
  const totalTokens = displayItems.reduce((sum, item) => sum + item.tokens, 0)
  const totalCost = displayItems.reduce((sum, item) => sum + (item.cost ?? 0), 0)
  const hasCost = displayItems.some((item) => item.cost !== null)
  const canDrill = group !== 'type'

  const formatMetric = (item: KettuBreakdownItem) =>
    metric === 'cost' && group !== 'type'
      ? formatShortUsd(item.cost)
      : metric === 'requests' && group !== 'type'
        ? formatCompactNumber(item.requests)
        : formatCompactNumber(item.tokens)

  const isSelected = (key: string) =>
    (group === 'model' && selectedModel === key) ||
    (group === 'billing' && selectedBillingKey === key) ||
    (group === 'agent' && selectedAgent === key)

  const handleRowClick = (key: string) => {
    if (group === 'model') {
      onDrillModel(selectedModel === key ? null : key)
    } else if (group === 'billing') {
      onDrillBilling(selectedBillingKey === key ? 'all' : key)
    } else if (group === 'agent') {
      const matchedAgent = KETTU_PROVIDER_ORDER.find((id) => id === key)
      if (matchedAgent) {
        onDrillAgent(selectedAgent === matchedAgent ? 'all' : matchedAgent)
      }
    }
  }

  return (
    <section
      className="tavro-u-card tavro-u-span-4 flex flex-col"
      aria-label={t('kettuUsage.breakdown.title', 'Breakdown')}
    >
      <header className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <h3 className="text-[13px] font-semibold text-foreground">
          {t('kettuUsage.breakdown.title', 'Breakdown')}
        </h3>
        <ToggleGroup
          aria-label={t('kettuUsage.breakdown.groupBy', 'Group by')}
          className="rounded-lg bg-muted/70 p-0.5"
          value={[group]}
          onValueChange={(next) => {
            const v = next[0]
            if (isKettuBreakdownGroup(v)) {
              setGroup(v)
              setExpanded(false)
              setHoverKey(null)
            }
          }}
        >
          <Toggle value="model" className={GROUP_PILL}>
            {t('kettuUsage.breakdown.model', 'Model')}
          </Toggle>
          <Toggle value="billing" className={GROUP_PILL}>
            {t('kettuUsage.breakdown.billing', 'Account/API')}
          </Toggle>
          <Toggle value="agent" className={GROUP_PILL}>
            {t('kettuUsage.breakdown.agent', 'Agent')}
          </Toggle>
          <Toggle value="type" className={GROUP_PILL}>
            {t('kettuUsage.breakdown.type', 'Type')}
          </Toggle>
        </ToggleGroup>
      </header>

      {displayItems.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          {t('kettuUsage.figures.none', 'No usage')}
        </div>
      ) : (
        <div className="flex flex-1 flex-col px-3.5 pb-3" onPointerLeave={() => setHoverKey(null)}>
          <div className="flex items-center gap-4 pb-3">
            <DonutChart items={visibleItems} activeKey={hoverKey} onHover={setHoverKey} />
            <div className="flex min-w-0 flex-col text-xs text-muted-foreground">
              <strong className="text-[22px] leading-7 font-semibold text-foreground tabular-nums">
                {metric === 'cost' && group !== 'type' && hasCost
                  ? formatShortUsd(totalCost)
                  : formatCompactNumber(totalTokens)}
              </strong>
              <span>
                {t('kettuUsage.breakdown.itemCount', '{{count}} items', {
                  count: displayItems.length
                })}
              </span>
              {hasCost ? (
                <span className="mt-1 text-foreground/80 tabular-nums">
                  {t('kettuUsage.breakdown.estCost', 'Est. {{cost}}', {
                    cost: formatShortUsd(totalCost)
                  })}
                </span>
              ) : null}
            </div>
          </div>

          <div
            className={`-mx-1.5 flex-1 ${expanded ? 'max-h-[260px] overflow-y-auto scrollbar-sleek' : ''}`}
          >
            <ul className="flex flex-col gap-0.5 text-xs">
              {visibleItems.map((item) => {
                const selected = isSelected(item.key)
                const dimmed = hoverKey !== null && hoverKey !== item.key
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      disabled={!canDrill}
                      onClick={() => handleRowClick(item.key)}
                      onPointerEnter={() => setHoverKey(item.key)}
                      className={`grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors ${
                        selected
                          ? 'bg-primary/12'
                          : canDrill
                            ? 'cursor-pointer hover:bg-muted/70'
                            : 'cursor-default'
                      }`}
                      style={{ opacity: dimmed ? 0.5 : 1 }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <i
                          className="size-2 shrink-0 rounded-[2px]"
                          style={{ background: item.color }}
                        />
                        <span
                          className={`truncate text-foreground ${item.mono ? 'font-mono text-[11px]' : ''}`}
                          title={item.detail ? `${item.label} · ${item.detail}` : item.label}
                        >
                          {item.label}
                        </span>
                      </span>
                      <span className="font-medium text-foreground tabular-nums">
                        {formatMetric(item)}
                      </span>
                      <span className="w-10 text-right text-muted-foreground tabular-nums">
                        {Math.round(item.share * 100)}%
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          {canExpand ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="mt-1.5 flex h-7 w-full items-center justify-center gap-1 rounded-md border-t border-border/50 text-xs font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            >
              <span>
                {expanded
                  ? t('kettuUsage.breakdown.collapse', 'Show top 5')
                  : t('kettuUsage.breakdown.expandAll', 'Show all {{count}}', {
                      count: displayItems.length
                    })}
              </span>
              <ChevronDown
                className={`size-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </button>
          ) : null}
        </div>
      )}
    </section>
  )
}
