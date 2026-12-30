import React from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type {
  UsageBillingBreakdownModel,
  UsageBillingBreakdownRow,
  UsageBillingSourceFilter
} from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import type { UsageBillingSource } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { UsageProviderMark } from '../t3-code/UsageProviderMark'
import { formatPercent, formatTokens, formatUsd } from '../t3-code/usage-format'
import { BillingBreakdownBottomPanels } from '../token-usage-breakdown/BillingBreakdownBottomPanels'
import {
  billingBadgeStyle,
  billingBadgeText,
  billingRowDetailText,
  billingRowLabel,
  BILLING_COLORS
} from '../token-usage-breakdown/billing-breakdown-display'

function BillingBadge({ billing }: { billing: UsageBillingSource }): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      className="inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-2xs font-medium leading-none"
      style={billingBadgeStyle(billing)}
    >
      {billingBadgeText(billing, t)}
    </span>
  )
}

function SelectableProviderRow({
  row,
  selected,
  onSelect
}: {
  row: UsageBillingBreakdownRow
  selected: boolean
  onSelect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const width = `${Math.max(0, Math.min(1, row.share)) * 100}%`
  const costLabel =
    row.costUsd !== null
      ? formatUsd(row.costUsd, locale)
      : row.billing === 'api' && row.hasUnpricedUsage
        ? t('tokenBreakdown.costNotReported', 'Cost not reported')
        : null

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        data-kettu-billing-row={row.key}
        aria-pressed={selected}
        className={`grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 text-left transition-colors md:grid-cols-[auto_minmax(0,1.15fr)_minmax(0,0.95fr)_minmax(8rem,1fr)_auto] md:gap-4 ${
          selected ? 'bg-primary/10' : 'hover:bg-muted/55'
        }`}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-background/80">
          <UsageProviderMark provider={row.provider} className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-foreground">
            {billingRowLabel(row, t)}
          </p>
          <p className="truncate text-xs text-muted-foreground">{billingRowDetailText(row, t)}</p>
        </div>
        <p className="col-span-2 text-xs text-muted-foreground tabular-nums md:col-span-1">
          {t('tokenBreakdown.rowSplit', 'Input {{input}} / Output {{output}} / Cache {{cache}}', {
            input: formatTokens(row.inputTokens),
            output: formatTokens(row.outputTokens),
            cache: formatTokens(row.cachedTokens)
          })}
        </p>
        <div className="col-span-2 flex items-center gap-2.5 md:col-span-1">
          <div
            className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted/80"
            aria-hidden
          >
            <div
              className="h-full rounded-full"
              style={{ width, backgroundColor: BILLING_COLORS[row.billing] }}
            />
          </div>
          <span className="w-11 shrink-0 text-right text-xs text-foreground tabular-nums">
            {formatPercent(row.share)}
          </span>
        </div>
        <div className="col-span-2 flex items-baseline justify-between gap-2 md:col-span-1 md:flex-col md:items-end md:gap-0.5">
          <span className="text-[13px] font-semibold text-foreground tabular-nums">
            {formatTokens(row.totalTokens)}
          </span>
          {costLabel ? (
            <span className="text-xs text-muted-foreground tabular-nums">{costLabel}</span>
          ) : null}
        </div>
      </button>
    </li>
  )
}

export function UsageBillingBreakdownSection({
  billing,
  billingSource,
  billingEntityKey,
  rangeLabel,
  now,
  onSelectSource,
  onSelectEntity
}: {
  billing: UsageBillingBreakdownModel
  billingSource: UsageBillingSourceFilter
  billingEntityKey: string
  rangeLabel: string
  now: number
  onSelectSource: (next: UsageBillingSourceFilter) => void
  onSelectEntity: (key: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { summary, groups } = billing
  const visibleGroups = groups.filter((group) => group.rows.length > 0)

  const subscriptionNames = groups[0].rows
    .slice(0, 2)
    .map((row) => row.label)
    .join(' / ')
  const apiCostDetail =
    summary.apiCostUsd !== null
      ? t('tokenBreakdown.estimatedCost', 'Est. {{cost}}', {
          cost: formatUsd(summary.apiCostUsd, locale)
        })
      : summary.apiTokens > 0 && summary.apiHasUnpricedUsage
        ? t('tokenBreakdown.costNotReported', 'Cost not reported')
        : ''

  return (
    <section
      className="tavro-u-span-12 flex min-w-0 flex-col gap-3"
      data-kettu-billing-breakdown=""
      aria-label={t('kettuUsage.billingSection.title', 'Subscription accounts & API channels')}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            {t('kettuUsage.billingSection.title', 'Subscription accounts & API channels')}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              'kettuUsage.billingSection.subtitle',
              'Click a card or row to filter all charts by subscription account or API channel'
            )}
          </p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onSelectSource('all')}
          aria-pressed={billingSource === 'all' && billingEntityKey === 'all'}
          className="tavro-u-fig cursor-pointer"
        >
          <p className="text-xs font-medium text-muted-foreground">
            {t('tokenBreakdown.totalTokensLabel', '{{range}} total tokens', { range: rangeLabel })}
          </p>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {formatTokens(summary.totalTokens)}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
            {t(
              'tokenBreakdown.tokenSplit',
              'Input {{input}} · Output {{output}} · Cache {{cache}}',
              {
                input: formatTokens(summary.inputTokens),
                output: formatTokens(summary.outputTokens),
                cache: formatTokens(summary.cachedTokens)
              }
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onSelectSource(billingSource === 'subscription' ? 'all' : 'subscription')}
          aria-pressed={billingSource === 'subscription'}
          className="tavro-u-fig cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              {t('tokenBreakdown.subscriptionProvided', 'Subscription provided')}
            </p>
            <BillingBadge billing="subscription" />
          </div>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {formatTokens(summary.subscriptionTokens)}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
            {[
              t('tokenBreakdown.shareOfRange', '{{share}} of {{range}}', {
                share: formatPercent(summary.subscriptionShare),
                range: rangeLabel
              }),
              subscriptionNames
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onSelectSource(billingSource === 'api' ? 'all' : 'api')}
          aria-pressed={billingSource === 'api'}
          className="tavro-u-fig cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              {t('tokenBreakdown.apiProvided', 'API provided')}
            </p>
            <BillingBadge billing="api" />
          </div>
          <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {formatTokens(summary.apiTokens)}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
            {[
              t('tokenBreakdown.shareOfRange', '{{share}} of {{range}}', {
                share: formatPercent(summary.apiShare),
                range: rangeLabel
              }),
              apiCostDetail
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </button>
      </div>

      {visibleGroups.length > 0 ? (
        <div className="tavro-u-card overflow-hidden border border-border/50">
          {visibleGroups.map((group, index) => (
            <div
              key={group.billing}
              className={index > 0 ? 'border-t border-border/60' : undefined}
            >
              <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-2.5">
                <h3 className="text-xs font-semibold text-foreground">
                  {group.billing === 'subscription'
                    ? t('tokenBreakdown.groupSubscription', 'Subscription accounts')
                    : t('tokenBreakdown.groupApi', 'API channels (API Key / relay)')}
                </h3>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('tokenBreakdown.groupTokens', '{{tokens}} tokens', {
                    tokens: formatTokens(group.totalTokens)
                  })}
                </span>
              </div>
              <ul className="divide-y divide-border/40">
                {group.rows.map((row) => (
                  <SelectableProviderRow
                    key={row.key}
                    row={row}
                    selected={billingEntityKey === row.key}
                    onSelect={() => onSelectEntity(billingEntityKey === row.key ? 'all' : row.key)}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}

      {summary.records > 0 ? <BillingBreakdownBottomPanels model={billing} now={now} /> : null}
    </section>
  )
}
