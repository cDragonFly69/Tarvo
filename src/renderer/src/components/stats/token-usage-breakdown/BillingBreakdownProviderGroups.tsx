import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type {
  UsageBillingBreakdownGroup,
  UsageBillingBreakdownRow
} from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import type { UsageBillingSource } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { UsageProviderMark } from '../t3-code/UsageProviderMark'
import { formatPercent, formatTokens, formatUsd } from '../t3-code/usage-format'
import { billingRowDetailText, billingRowLabel, BILLING_COLORS } from './billing-breakdown-display'

function groupTitle(billing: UsageBillingSource, t: ReturnType<typeof useTranslate>): string {
  return billing === 'subscription'
    ? t('tokenBreakdown.groupSubscription', 'Subscription accounts')
    : t('tokenBreakdown.groupApi', 'API channels (API Key / relay)')
}

function ProviderRow({ row }: { row: UsageBillingBreakdownRow }) {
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
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 px-5 py-3.5 md:grid-cols-[auto_minmax(0,1.15fr)_minmax(0,0.95fr)_minmax(9rem,1fr)_auto] md:gap-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
        <UsageProviderMark provider={row.provider} className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground">{billingRowLabel(row, t)}</p>
        <p className="truncate text-xs text-muted-foreground">{billingRowDetailText(row, t)}</p>
      </div>
      <p className="col-span-2 text-xs text-muted-foreground tabular-nums md:col-span-1">
        {t('tokenBreakdown.rowSplit', 'Input {{input}} / Output {{output}} / Cache {{cache}}', {
          input: formatTokens(row.inputTokens),
          output: formatTokens(row.outputTokens),
          cache: formatTokens(row.cachedTokens)
        })}
      </p>
      <div className="col-span-2 flex items-center gap-3 md:col-span-1">
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted/80" aria-hidden>
          <div
            className="h-full rounded-full"
            style={{ width, backgroundColor: BILLING_COLORS[row.billing] }}
          />
        </div>
        <span className="w-12 shrink-0 text-right text-xs text-foreground tabular-nums">
          {formatPercent(row.share)}
        </span>
      </div>
      <div className="col-span-2 flex items-baseline justify-between gap-2 md:col-span-1 md:flex-col md:items-end md:gap-0.5">
        <span className="text-sm font-semibold text-foreground tabular-nums">
          {formatTokens(row.totalTokens)}
        </span>
        {costLabel ? (
          <span className="text-xs text-muted-foreground tabular-nums">{costLabel}</span>
        ) : null}
      </div>
    </li>
  )
}

export function BillingBreakdownProviderGroups({
  groups
}: {
  groups: readonly UsageBillingBreakdownGroup[]
}) {
  const t = useTranslate()
  const visibleGroups = groups.filter((group) => group.rows.length > 0)
  if (visibleGroups.length === 0) {
    return null
  }
  return (
    <section
      className="overflow-hidden rounded-xl border border-border/70 bg-card"
      aria-label={t('tokenBreakdown.providerBreakdown', 'Provider breakdown')}
    >
      {visibleGroups.map((group, index) => (
        <div key={group.billing} className={index > 0 ? 'border-t border-border/70' : undefined}>
          <div className="flex items-center justify-between gap-3 border-b border-border/50 px-5 py-3">
            <h3 className="text-sm font-semibold text-foreground">
              {groupTitle(group.billing, t)}
            </h3>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t('tokenBreakdown.groupTokens', '{{tokens}} tokens', {
                tokens: formatTokens(group.totalTokens)
              })}
            </span>
          </div>
          <ul className="divide-y divide-border/50">
            {group.rows.map((row) => (
              <ProviderRow key={row.key} row={row} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
