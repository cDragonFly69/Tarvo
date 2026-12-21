import { useMemo, useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import type { UsageLogProvider } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import {
  buildUsageBillingBreakdown,
  type UsageBillingRange,
  type UsageBillingSourceFilter
} from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import { localUsageDayKey } from '../../../../../shared/agent-usage/analytics/usage-billing-time-window'
import { BillingBreakdownBottomPanels } from './BillingBreakdownBottomPanels'
import { BillingBreakdownFilterBar } from './BillingBreakdownFilterBar'
import { BillingBreakdownProviderGroups } from './BillingBreakdownProviderGroups'
import { BillingBreakdownSummaryCards } from './BillingBreakdownSummaryCards'
import { useTokenUsageBreakdownData } from './use-token-usage-breakdown-data'

function currentMonthStartKey(): string {
  const today = new Date()
  return localUsageDayKey(new Date(today.getFullYear(), today.getMonth(), 1))
}

export function TokenUsageBreakdownPane({
  providers,
  scope = 'all'
}: {
  providers: readonly UsageLogProvider[]
  scope?: 'all' | 'tavro'
}) {
  const t = useTranslate()
  const [range, setRange] = useState<UsageBillingRange>('month')
  const [source, setSource] = useState<UsageBillingSourceFilter>('all')
  const [provider, setProvider] = useState('all')
  const [customStart, setCustomStart] = useState(currentMonthStartKey)
  const [customEnd, setCustomEnd] = useState(() => localUsageDayKey(new Date()))
  const [initialNow] = useState(() => Date.now())
  const data = useTokenUsageBreakdownData(providers, scope)
  const now = data.updatedAt ?? initialNow
  const model = useMemo(
    () =>
      buildUsageBillingBreakdown(
        data.rows,
        { range, source, provider, customStart, customEnd, now },
        data.context
      ),
    [customEnd, customStart, data.context, data.rows, now, provider, range, source]
  )
  const resetFilters = () => {
    setRange('month')
    setSource('all')
    setProvider('all')
  }
  return (
    <div
      data-slot="token-usage-breakdown"
      className="flex min-w-0 flex-col gap-5"
      aria-busy={data.busy}
    >
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          {t('tokenBreakdown.title', 'Token consumption breakdown')}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            'tokenBreakdown.subtitle',
            'By time, billing source (subscriptions / API), and provider'
          )}
        </p>
      </header>
      <BillingBreakdownFilterBar
        range={range}
        source={source}
        provider={provider}
        customStart={customStart}
        customEnd={customEnd}
        now={now}
        providerOptions={model.providerOptions}
        onRangeChange={setRange}
        onSourceChange={setSource}
        onProviderChange={setProvider}
        onCustomStartChange={setCustomStart}
        onCustomEndChange={setCustomEnd}
      />
      {data.error && data.rows.length > 0 ? (
        <p role="alert" className="text-xs text-destructive">
          {t(
            'tokenBreakdown.loadFailed',
            'Usage records could not be refreshed: {{providers}}. Last confirmed records are retained.',
            { providers: data.error }
          )}
        </p>
      ) : null}
      {data.loading ? (
        <div
          role="status"
          className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-card px-6 py-16 text-sm text-muted-foreground"
        >
          <LoadingSpinner className="size-5" />
          {t('tokenBreakdown.loading', 'Reading usage records…')}
        </div>
      ) : model.summary.records === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-card px-6 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl border border-border/60 bg-muted/40">
            <BarChart3 className="size-6 text-muted-foreground" aria-hidden />
          </span>
          <div className="flex max-w-md flex-col gap-1">
            <p className="text-sm font-medium text-foreground">
              {data.error
                ? t('tokenBreakdown.loadFailedTitle', 'Usage records are unavailable')
                : t('tokenBreakdown.emptyTitle', 'No consumption records')}
            </p>
            <p className="text-xs text-muted-foreground">
              {data.error
                ? t(
                    'tokenBreakdown.loadFailedDescription',
                    '{{providers}} returned no records. Try again after the usage scan finishes.',
                    { providers: data.error }
                  )
                : t(
                    'tokenBreakdown.emptyDescription',
                    'Adjust the time range, billing source, or provider to see records.'
                  )}
            </p>
          </div>
          {data.error ? (
            <Button variant="outline" size="sm" onClick={data.refresh}>
              {t('tokenBreakdown.retry', 'Retry')}
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={resetFilters}>
              {t('tokenBreakdown.resetFilters', 'Reset filters')}
            </Button>
          )}
        </div>
      ) : (
        <>
          <BillingBreakdownSummaryCards model={model} range={range} />
          <BillingBreakdownProviderGroups groups={model.groups} />
          <BillingBreakdownBottomPanels model={model} now={now} />
        </>
      )}
    </div>
  )
}
