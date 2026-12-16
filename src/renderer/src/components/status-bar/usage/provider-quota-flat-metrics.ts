import type { Translate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { buildQuotaCardGroups, type QuotaCardMetric } from './provider-quota-card-groups'

/**
 * Flattened quota metrics for compact per-account lists (e.g. SidebarAccountPopoverCard).
 * Preserves the normalized model/pool group prefix so multi-pool providers never show
 * duplicate window labels such as two identical "5h" bars.
 */
export function buildFlatQuotaMetrics(
  limits: ProviderRateLimits,
  t: Translate,
  maxItems = 3
): QuotaCardMetric[] {
  const groups = buildQuotaCardGroups(limits, t)
  const short = t('modelRoute.quotaFiveHour', '5h')
  const weekly = t('modelRoute.quotaWeekly', 'Weekly')
  const flattened = groups.flatMap((group) =>
    group.metrics.map((metric) => {
      const windowLabel =
        metric.label === short
          ? t('sidebar.accountQuota.shortLabel', '5h')
          : metric.label === weekly
            ? t('sidebar.accountQuota.weeklyLabel', 'Wk')
            : metric.label
      return { metric, label: group.title ? `${group.title} ${windowLabel}` : windowLabel }
    })
  )
  const labelCounts = new Map<string, number>()
  for (const item of flattened) {
    labelCounts.set(item.label, (labelCounts.get(item.label) ?? 0) + 1)
  }
  return flattened.slice(0, maxItems).map((item) => {
    const resolvedLabel =
      (labelCounts.get(item.label) ?? 0) > 1 && item.metric.rawLabel
        ? item.metric.rawLabel
        : item.label
    return resolvedLabel === item.metric.label
      ? item.metric
      : { ...item.metric, label: resolvedLabel }
  })
}
