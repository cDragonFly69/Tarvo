import { useState } from 'react'
import { Maximize2 } from 'lucide-react'
import { Button } from '../ui/button'
import { UsageOverview } from './t3-code/UsageOverview'
import { openT3UsageModal } from './t3-code/T3UsageModal'
import { UsageOverviewFilters } from './UsageOverviewFilters'
import { UsageOverviewProviders } from './UsageOverviewProviders'
import { UsageOverviewFeedback } from './UsageOverviewFeedback'
import { useUsageOverviewData } from './use-usage-overview-data'
import type { UsageDisplayMetric, UsageProviderFilter } from './usage-overview-types'
import { getIntlLocale, translate } from '@/i18n/i18n'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'

function formatUpdatedAt(
  timestamp: number | null,
  t: Translate = translate,
  intlLocale: string = getIntlLocale()
): string {
  if (!timestamp) {
    return t('auto.components.stats.usageFormatters.notScannedYet', 'Not scanned yet')
  }
  return t('auto.components.stats.usageFormatters.updatedAt', 'Updated {{time}}', {
    time: new Date(timestamp).toLocaleString(intlLocale)
  })
}

export function UsageOverviewPane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [providerFilter, setProviderFilter] = useState<UsageProviderFilter>('all')
  const [metric, setMetric] = useState<UsageDisplayMetric>('cost')
  const data = useUsageOverviewData(providerFilter, metric)

  return (
    <div className="space-y-4" data-testid="usage-overview-pane">
      <section className="@container rounded-lg border border-border/60 bg-card/30 p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">
              {t('auto.components.stats.UsageOverviewPane.c760c481c5', 'Usage Overview')}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatUpdatedAt(data.overview.lastUpdatedAt, t, intlLocale)}
              {data.selectedOverview.hasPartialCost
                ? t(
                    'auto.components.stats.UsageOverviewPane.55c910f4f1',
                    '- some model prices are unavailable'
                  )
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <UsageOverviewFilters
              providers={data.overview.providers}
              providerFilter={providerFilter}
              selectedScope={data.selectedScope}
              selectedRange={data.selectedRange}
              rangeLabel={data.rangeLabel}
              canRefresh={data.canRefresh}
              isScanning={data.isScanning}
              onProviderChange={setProviderFilter}
              onScopeChange={data.setScopeForAll}
              onRangeChange={data.setRangeForAll}
              onRefresh={data.refresh}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => openT3UsageModal(metric)}
            >
              <Maximize2 className="size-3.5" aria-hidden />
              <span>{t('t3Usage.openModalButton', 'Full view')}</span>
            </Button>
          </div>
        </div>

        <UsageOverviewFeedback data={data} />
        {data.selectedProviders.some((p) => (p.missingUsageEvents ?? 0) > 0) ? (
          <p className="my-4 text-sm text-muted-foreground">
            {t(
              't3Usage.source.antigravityScope',
              'Antigravity totals cover Tavro-managed sessions only. Unreported tokens and costs are not estimated.'
            )}
          </p>
        ) : null}

        {data.allProvidersKnown && !data.selectedOverview.hasAnyEnabledProvider ? (
          <div className="mt-4 rounded-lg border border-dashed border-border/60 bg-card/30 px-4 py-5">
            <div className="max-w-xl space-y-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">
                  {t('auto.components.stats.UsageOverviewPane.49405ccc8d', 'Start tracking tokens')}
                </h4>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(
                    'auto.components.stats.UsageOverviewPane.6c00c46815',
                    'Enable a provider to scan local agent logs and build the combined token ledger.'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => data.enableProvider('claude')}
                  disabled={!data.knownProviders.claude}
                >
                  {t('auto.components.stats.UsageOverviewPane.0ea0cae435', 'Enable Claude')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => data.enableProvider('codex')}
                  disabled={!data.knownProviders.codex}
                >
                  {t('auto.components.stats.UsageOverviewPane.2f1ee2878b', 'Enable Codex')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => data.enableProvider('opencode')}
                  disabled={!data.knownProviders.opencode}
                >
                  {t('auto.components.stats.UsageOverviewPane.2d13e57f72', 'Enable OpenCode')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => data.enableProvider('muse')}
                  disabled={!data.knownProviders.muse}
                >
                  {t('auto.components.stats.UsageOverviewPane.enableMuse', 'Enable Muse')}
                </Button>
              </div>
            </div>
          </div>
        ) : data.selectedOverview.hasAnyEnabledProvider &&
          data.selectedOverview.hasAnyData &&
          !data.hasOnlyUnreportedUsage &&
          !data.hasMixedFilters ? (
          <UsageOverview
            overview={data.selectedOverview}
            days={data.trendDays}
            hourly={data.hourly}
            chartWindow={data.chartWindow}
            rangeLabel={
              data.selectedRange === 'all'
                ? t(
                    'auto.components.stats.UsageOverviewPane.trendRecent90Days',
                    'Last 90 days shown'
                  )
                : undefined
            }
            metric={metric}
            modelRows={data.modelRows}
            onMetricChange={setMetric}
          />
        ) : null}
      </section>

      <UsageOverviewProviders
        overview={data.selectedOverview}
        knownProviders={data.knownProviders}
        onEnable={data.enableProvider}
      />
    </div>
  )
}
