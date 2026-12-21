import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Toggle, ToggleGroup } from '../t3-code/UsageToggleGroup'
import type {
  UsageBillingProviderOption,
  UsageBillingRange,
  UsageBillingSourceFilter
} from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import { billingRowLabel } from './billing-breakdown-display'

const PILL_CLASS =
  'h-7 rounded-full px-3 text-xs font-medium data-[state=on]:bg-foreground data-[state=on]:text-background data-[state=on]:shadow-none dark:data-[state=on]:bg-foreground dark:data-[state=on]:text-background sm:text-xs'

function isUsageBillingRange(value: string | undefined): value is UsageBillingRange {
  return value === 'today' || value === '7d' || value === 'month' || value === 'custom'
}

function isUsageBillingSourceFilter(value: string | undefined): value is UsageBillingSourceFilter {
  return value === 'all' || value === 'subscription' || value === 'api'
}

export function BillingBreakdownFilterBar({
  range,
  source,
  provider,
  customStart,
  customEnd,
  now,
  providerOptions,
  onRangeChange,
  onSourceChange,
  onProviderChange,
  onCustomStartChange,
  onCustomEndChange
}: {
  range: UsageBillingRange
  source: UsageBillingSourceFilter
  provider: string
  customStart: string
  customEnd: string
  now: number
  providerOptions: readonly UsageBillingProviderOption[]
  onRangeChange: (value: UsageBillingRange) => void
  onSourceChange: (value: UsageBillingSourceFilter) => void
  onProviderChange: (value: string) => void
  onCustomStartChange: (value: string) => void
  onCustomEndChange: (value: string) => void
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'short' }).format(now)
  const rangeOptions: readonly { value: UsageBillingRange; label: string }[] = [
    { value: 'today', label: t('tokenBreakdown.rangeToday', 'Today') },
    { value: '7d', label: t('tokenBreakdown.range7d', 'Last 7 days') },
    {
      value: 'month',
      label: t('tokenBreakdown.rangeMonthWithLabel', 'This month ({{month}})', {
        month: monthLabel
      })
    },
    { value: 'custom', label: t('tokenBreakdown.rangeCustom', 'Custom') }
  ]
  const sourceOptions: readonly { value: UsageBillingSourceFilter; label: string }[] = [
    { value: 'all', label: t('tokenBreakdown.sourceAll', 'All sources') },
    { value: 'subscription', label: t('tokenBreakdown.sourceSubscription', 'Subscriptions') },
    { value: 'api', label: t('tokenBreakdown.sourceApi', 'API channels') }
  ]
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          aria-label={t('tokenBreakdown.rangeFilter', 'Time range')}
          className="rounded-full bg-muted/60 p-0.5"
          value={[range]}
          onValueChange={(next) => {
            const value = next[0]
            if (isUsageBillingRange(value)) {
              onRangeChange(value)
            }
          }}
        >
          {rangeOptions.map((option) => (
            <Toggle key={option.value} className={PILL_CLASS} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>
        <ToggleGroup
          aria-label={t('tokenBreakdown.sourceFilter', 'Billing source')}
          className="rounded-full bg-muted/60 p-0.5"
          value={[source]}
          onValueChange={(next) => {
            const value = next[0]
            if (isUsageBillingSourceFilter(value)) {
              onSourceChange(value)
            }
          }}
        >
          {sourceOptions.map((option) => (
            <Toggle key={option.value} className={PILL_CLASS} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {range === 'custom' ? (
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              density="compact"
              className="w-[8.25rem]"
              aria-label={t('tokenBreakdown.customStart', 'Start date')}
              value={customStart}
              onChange={(event) => onCustomStartChange(event.target.value)}
            />
            <span className="text-xs text-muted-foreground" aria-hidden>
              –
            </span>
            <Input
              type="date"
              density="compact"
              className="w-[8.25rem]"
              aria-label={t('tokenBreakdown.customEnd', 'End date')}
              value={customEnd}
              onChange={(event) => onCustomEndChange(event.target.value)}
            />
          </div>
        ) : null}
        <Select value={provider} onValueChange={onProviderChange}>
          <SelectTrigger
            size="sm"
            density="compact"
            className="min-w-36"
            aria-label={t('tokenBreakdown.providerFilter', 'Provider')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end" position="popper">
            <SelectItem value="all">{t('tokenBreakdown.allProviders', 'All providers')}</SelectItem>
            {providerOptions.map((option) => (
              <SelectItem key={option.key} value={option.key}>
                {billingRowLabel(option, t)}
                {option.detail ? ` · ${option.detail}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
