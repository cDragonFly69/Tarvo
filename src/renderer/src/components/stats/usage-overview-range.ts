import type { UsageRange } from './usage-overview-types'
import type { useTranslate } from '@/i18n/use-translate'

const MAX_TREND_DAYS = 90

export function getRangeDayCount(range: UsageRange): number {
  switch (range) {
    case '24h':
      return 2
    case '7d':
      return 7
    case '30d':
      return 30
    case '90d':
    case 'all':
      return MAX_TREND_DAYS
  }
}

export function getRangeLabel(
  range: UsageRange | undefined,
  t: ReturnType<typeof useTranslate>
): string {
  if (!range) {
    return t('auto.components.stats.UsageOverviewPane.mixedFilters', 'Mixed filters')
  }
  if (range === 'all') {
    return t('auto.components.stats.UsageOverviewPane.rangeAll', 'All time')
  }
  if (range === '24h') {
    return t('t3Usage.source.past24h', 'Past 24 hours')
  }
  return t('auto.components.stats.UsageOverviewPane.rangeDays', 'Last {{days}} days', {
    days: Number.parseInt(range, 10)
  })
}
