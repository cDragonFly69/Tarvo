import type { CSSProperties } from 'react'
import type { Translate } from '@/i18n/use-translate'
import type {
  UsageBillingSource,
  UsageLogProvider
} from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { USAGE_BILLING_PROVIDER_DEFAULTS } from '../../../../../shared/agent-usage/analytics/usage-billing-classification'

export const BILLING_COLORS: Readonly<Record<UsageBillingSource, string>> = {
  subscription: 'var(--chart-2)',
  api: 'var(--status-success)'
}

export function billingBadgeStyle(billing: UsageBillingSource): CSSProperties {
  const color = BILLING_COLORS[billing]
  return {
    color,
    backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`
  }
}

export type BillingRowLike = {
  billing: UsageBillingSource
  provider: UsageLogProvider
  label: string
  detail: string | null
}

export function billingRowLabel(row: BillingRowLike, t: Translate): string {
  const isDefaultSubscription =
    row.billing === 'subscription' &&
    row.label === USAGE_BILLING_PROVIDER_DEFAULTS[row.provider].label
  return isDefaultSubscription
    ? t('tokenBreakdown.subscriptionMembership', '{{provider}} membership', {
        provider: row.label
      })
    : row.label
}

export function billingBadgeText(billing: UsageBillingSource, t: Translate): string {
  return billing === 'subscription'
    ? t('tokenBreakdown.badgeSubscription', 'Subscription')
    : t('tokenBreakdown.badgeApi', 'API')
}

export function billingRowDetailText(row: BillingRowLike, t: Translate): string {
  if (row.billing === 'subscription') {
    return row.detail
      ? t('tokenBreakdown.subtitleSubscriptionAccount', 'Subscription · {{account}}', {
          account: row.detail
        })
      : t('tokenBreakdown.subtitleSubscription', 'Subscription')
  }
  return row.detail
    ? t('tokenBreakdown.subtitleApiDetail', 'API · {{detail}}', { detail: row.detail })
    : t('tokenBreakdown.badgeApi', 'API')
}
