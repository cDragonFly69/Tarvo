import React from 'react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type {
  UsageBillingProviderOption,
  UsageBillingSourceFilter
} from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import { billingRowLabel } from '../token-usage-breakdown/billing-breakdown-display'
import { Toggle, ToggleGroup } from '../t3-code/UsageToggleGroup'
import { KETTU_PROVIDER_LABELS, KETTU_PROVIDER_ORDER } from './kettu-usage-palette'
import type { KettuUsageFilters, KettuUsageRange } from './kettu-usage-types'
import { UsageActiveFilterChips } from './UsageActiveFilterChips'

const SEG_PILL =
  'h-6.5 rounded-md px-2.5 text-xs font-medium data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs sm:text-xs'

export function UsageStickyFilterBar({
  stuck,
  filters,
  dateSpanLabel,
  providerOptions,
  onFiltersChange,
  onClearDrill
}: {
  stuck: boolean
  filters: KettuUsageFilters
  dateSpanLabel: string
  providerOptions: readonly UsageBillingProviderOption[]
  onFiltersChange: (patch: Partial<KettuUsageFilters>) => void
  onClearDrill: () => void
}): React.JSX.Element {
  const t = useTranslate()

  const rangeOptions: readonly { value: KettuUsageRange; label: string }[] = [
    { value: 'today', label: t('kettuUsage.ranges.today', 'Today') },
    { value: '7d', label: t('kettuUsage.ranges.7d', '7d') },
    { value: '30d', label: t('kettuUsage.ranges.30d', '30d') },
    { value: '90d', label: t('kettuUsage.ranges.90d', '90d') },
    { value: 'all', label: t('kettuUsage.ranges.all', 'All') },
    { value: 'custom', label: t('kettuUsage.ranges.custom', 'Custom') }
  ]

  const sourceOptions: readonly { value: UsageBillingSourceFilter; label: string }[] = [
    { value: 'all', label: t('tokenBreakdown.sourceAll', 'All sources') },
    { value: 'subscription', label: t('kettuUsage.filters.sourceSubscription', 'Subscriptions') },
    { value: 'api', label: t('tokenBreakdown.sourceApi', 'API channels') }
  ]

  const scopedOptions =
    filters.billingSource === 'all'
      ? providerOptions
      : providerOptions.filter((opt) => opt.billing === filters.billingSource)

  const selectedEntity = providerOptions.find((o) => o.key === filters.billingEntityKey) ?? null

  return (
    <div className="tavro-u-bar tavro-u-pad" data-stuck={stuck ? 'true' : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          aria-label={t('kettuUsage.filters.range', 'Time range')}
          className="rounded-lg bg-muted/65 p-0.5"
          value={[filters.range]}
          onValueChange={(next) => {
            const v = rangeOptions.find((opt) => opt.value === next[0])?.value
            if (v) {
              onFiltersChange({ range: v })
            }
          }}
        >
          {rangeOptions.map((opt) => (
            <Toggle key={opt.value} value={opt.value} className={SEG_PILL}>
              {opt.label}
            </Toggle>
          ))}
        </ToggleGroup>

        {filters.range === 'custom' ? (
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              density="compact"
              className="w-[7.8rem]"
              aria-label={t('tokenBreakdown.customStart', 'Start date')}
              value={filters.customStart}
              onChange={(e) => onFiltersChange({ customStart: e.target.value })}
            />
            <span className="text-xs text-muted-foreground">–</span>
            <Input
              type="date"
              density="compact"
              className="w-[7.8rem]"
              aria-label={t('tokenBreakdown.customEnd', 'End date')}
              value={filters.customEnd}
              onChange={(e) => onFiltersChange({ customEnd: e.target.value })}
            />
          </div>
        ) : null}

        <span aria-hidden="true" className="h-4 w-px bg-border" />

        <ToggleGroup
          aria-label={t('tokenBreakdown.sourceFilter', 'Billing source')}
          className="rounded-lg bg-muted/65 p-0.5"
          data-kettu-billing-source-filter=""
          value={[filters.billingSource]}
          onValueChange={(next) => {
            const v = sourceOptions.find((opt) => opt.value === next[0])?.value
            if (v) {
              const keepEntity =
                filters.billingEntityKey !== 'all' &&
                (v === 'all' ||
                  providerOptions.some(
                    (opt) => opt.key === filters.billingEntityKey && opt.billing === v
                  ))
              onFiltersChange({
                billingSource: v,
                ...(keepEntity ? {} : { billingEntityKey: 'all' })
              })
            }
          }}
        >
          {sourceOptions.map((opt) => (
            <Toggle key={opt.value} value={opt.value} className={SEG_PILL}>
              {opt.label}
            </Toggle>
          ))}
        </ToggleGroup>

        <Select
          value={filters.billingEntityKey}
          onValueChange={(value) => onFiltersChange({ billingEntityKey: value })}
        >
          <SelectTrigger
            size="xs"
            data-kettu-account-api-select=""
            className="min-w-36 max-w-56"
            aria-label={t('kettuUsage.filters.accountOrApi', 'Account / API channel')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" position="popper">
            <SelectItem value="all">
              {filters.billingSource === 'subscription'
                ? t('kettuUsage.filters.allSubscriptionAccounts', 'All subscription accounts')
                : filters.billingSource === 'api'
                  ? t('kettuUsage.filters.allApiChannels', 'All API channels')
                  : t('kettuUsage.filters.allAccountsAndApis', 'All accounts & APIs')}
            </SelectItem>
            {scopedOptions.map((opt) => (
              <SelectItem key={opt.key} value={opt.key}>
                {billingRowLabel(opt, t)}
                {opt.detail ? ` · ${opt.detail}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.agent}
          onValueChange={(value) => {
            const nextAgent =
              value === 'all' ? 'all' : KETTU_PROVIDER_ORDER.find((id) => id === value)
            if (nextAgent) {
              onFiltersChange({ agent: nextAgent })
            }
          }}
        >
          <SelectTrigger
            size="xs"
            className="min-w-28"
            aria-label={t('kettuUsage.filters.agent', 'Agent')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" position="popper">
            <SelectItem value="all">{t('kettuUsage.filters.allAgents', 'All agents')}</SelectItem>
            {KETTU_PROVIDER_ORDER.map((id) => (
              <SelectItem key={id} value={id}>
                {KETTU_PROVIDER_LABELS[id]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.scope}
          onValueChange={(value) => {
            if (value === 'all' || value === 'tavro') {
              onFiltersChange({ scope: value })
            }
          }}
        >
          <SelectTrigger
            size="xs"
            className="min-w-24"
            aria-label={t('kettuUsage.filters.scope', 'Source')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" position="popper">
            <SelectItem value="all">{t('kettuUsage.filters.scopeAll', 'All logs')}</SelectItem>
            <SelectItem value="tavro">
              {t('kettuUsage.filters.scopeTavro', 'Tavro only')}
            </SelectItem>
          </SelectContent>
        </Select>

        <span className="ml-auto hidden text-xs text-muted-foreground tabular-nums xl:inline">
          {dateSpanLabel}
        </span>
      </div>

      <UsageActiveFilterChips
        filters={filters}
        selectedEntity={selectedEntity}
        onFiltersChange={onFiltersChange}
        onClearDrill={onClearDrill}
      />
    </div>
  )
}
