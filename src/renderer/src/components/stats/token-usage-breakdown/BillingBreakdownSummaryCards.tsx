import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type {
  UsageBillingBreakdownModel,
  UsageBillingRange
} from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import type { UsageBillingSource } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { formatPercent, formatTokens, formatUsd } from '../t3-code/usage-format'
import { billingBadgeStyle, billingBadgeText } from './billing-breakdown-display'

function BillingBadge({ billing }: { billing: UsageBillingSource }) {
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

export function BillingBreakdownSummaryCards({
  model,
  range
}: {
  model: UsageBillingBreakdownModel
  range: UsageBillingRange
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const rangeLabel =
    range === 'today'
      ? t('tokenBreakdown.rangeLabelToday', 'Today')
      : range === '7d'
        ? t('tokenBreakdown.rangeLabel7d', 'Last 7 days')
        : range === 'month'
          ? t('tokenBreakdown.rangeLabelMonth', 'This month')
          : t('tokenBreakdown.rangeLabelCustom', 'Custom')
  const { summary, groups } = model
  const subscriptionNames = groups[0].rows
    .slice(0, 2)
    .map((row) => row.label)
    .join(' / ')
  const subscriptionDetail = [
    t('tokenBreakdown.shareOfRange', '{{share}} of {{range}}', {
      share: formatPercent(summary.subscriptionShare),
      range: rangeLabel
    }),
    subscriptionNames
  ]
    .filter(Boolean)
    .join(' · ')
  const apiCostDetail =
    summary.apiCostUsd !== null
      ? t('tokenBreakdown.estimatedCost', 'Est. {{cost}}', {
          cost: formatUsd(summary.apiCostUsd, locale)
        })
      : summary.apiTokens > 0 && summary.apiHasUnpricedUsage
        ? t('tokenBreakdown.costNotReported', 'Cost not reported')
        : ''
  const apiDetail = [
    t('tokenBreakdown.shareOfRange', '{{share}} of {{range}}', {
      share: formatPercent(summary.apiShare),
      range: rangeLabel
    }),
    apiCostDetail
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <section
      className="grid gap-3 md:grid-cols-3"
      aria-label={t('tokenBreakdown.summaryCards', 'Consumption summary')}
    >
      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/70 bg-card px-5 py-4">
        <p className="text-xs font-medium text-muted-foreground">
          {t('tokenBreakdown.totalTokensLabel', '{{range}} total tokens', { range: rangeLabel })}
        </p>
        <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
          {formatTokens(summary.totalTokens)}
        </p>
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {t('tokenBreakdown.tokenSplit', 'Input {{input}} · Output {{output}} · Cache {{cache}}', {
            input: formatTokens(summary.inputTokens),
            output: formatTokens(summary.outputTokens),
            cache: formatTokens(summary.cachedTokens)
          })}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/70 bg-card px-5 py-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium text-muted-foreground">
            {t('tokenBreakdown.subscriptionProvided', 'Subscription provided')}
          </p>
          <BillingBadge billing="subscription" />
        </div>
        <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
          {formatTokens(summary.subscriptionTokens)}
        </p>
        <p
          className="truncate text-xs text-muted-foreground tabular-nums"
          title={subscriptionDetail}
        >
          {subscriptionDetail}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/70 bg-card px-5 py-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium text-muted-foreground">
            {t('tokenBreakdown.apiProvided', 'API provided')}
          </p>
          <BillingBadge billing="api" />
        </div>
        <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
          {formatTokens(summary.apiTokens)}
        </p>
        <p className="truncate text-xs text-muted-foreground tabular-nums" title={apiDetail}>
          {apiDetail}
        </p>
      </div>
    </section>
  )
}
