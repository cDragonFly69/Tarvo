import React from 'react'
import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { UsageBillingProviderOption } from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import { billingRowLabel } from '../token-usage-breakdown/billing-breakdown-display'
import { KETTU_PROVIDER_LABELS } from './kettu-usage-palette'
import type { KettuUsageFilters } from './kettu-usage-types'

export function UsageActiveFilterChips({
  filters,
  selectedEntity,
  onFiltersChange,
  onClearDrill
}: {
  filters: KettuUsageFilters
  selectedEntity: UsageBillingProviderOption | null
  onFiltersChange: (patch: Partial<KettuUsageFilters>) => void
  onClearDrill: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const hasActiveChips =
    filters.billingSource !== 'all' ||
    filters.billingEntityKey !== 'all' ||
    filters.agent !== 'all' ||
    filters.model !== null

  if (!hasActiveChips) {
    return null
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      {filters.billingSource !== 'all' ? (
        <button
          type="button"
          onClick={() => onFiltersChange({ billingSource: 'all', billingEntityKey: 'all' })}
          className="inline-flex h-6 items-center gap-1 rounded-md bg-primary/10 px-2 text-xs font-medium text-foreground hover:bg-primary/15"
        >
          <span className="text-muted-foreground">
            {t('tokenBreakdown.sourceFilter', 'Billing source')}:
          </span>
          <span>
            {filters.billingSource === 'subscription'
              ? t('tokenBreakdown.sourceSubscription', 'Subscriptions')
              : t('tokenBreakdown.sourceApi', 'API channels')}
          </span>
          <X className="size-3 text-muted-foreground" />
        </button>
      ) : null}
      {selectedEntity ? (
        <button
          type="button"
          onClick={() => onFiltersChange({ billingEntityKey: 'all' })}
          className="inline-flex h-6 items-center gap-1 rounded-md bg-primary/10 px-2 text-xs font-medium text-foreground hover:bg-primary/15"
        >
          <span className="text-muted-foreground">
            {selectedEntity.billing === 'subscription'
              ? t('kettuUsage.filters.chipAccount', 'Account')
              : t('kettuUsage.filters.chipApi', 'API')}
            :
          </span>
          <span className="max-w-44 truncate">{billingRowLabel(selectedEntity, t)}</span>
          <X className="size-3 text-muted-foreground" />
        </button>
      ) : null}
      {filters.agent !== 'all' ? (
        <button
          type="button"
          onClick={() => onFiltersChange({ agent: 'all' })}
          className="inline-flex h-6 items-center gap-1 rounded-md bg-primary/10 px-2 text-xs font-medium text-foreground hover:bg-primary/15"
        >
          <span className="text-muted-foreground">{t('kettuUsage.filters.agent', 'Agent')}:</span>
          <span>{KETTU_PROVIDER_LABELS[filters.agent]}</span>
          <X className="size-3 text-muted-foreground" />
        </button>
      ) : null}
      {filters.model !== null ? (
        <button
          type="button"
          onClick={() => onFiltersChange({ model: null })}
          className="inline-flex h-6 items-center gap-1 rounded-md bg-primary/10 px-2 text-xs font-medium text-foreground hover:bg-primary/15"
        >
          <span className="text-muted-foreground">
            {t('kettuUsage.filters.chipModel', 'Model')}:
          </span>
          <span className="max-w-48 truncate font-mono text-[11px]">{filters.model}</span>
          <X className="size-3 text-muted-foreground" />
        </button>
      ) : null}
      <button
        type="button"
        onClick={onClearDrill}
        className="h-6 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        {t('tokenBreakdown.resetFilters', 'Reset filters')}
      </button>
    </div>
  )
}
