import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useOwnerUsageRateLimits } from '@/components/status-bar/usage/use-owner-usage-rate-limits'
import { useResetCountdownClock } from '@/components/status-bar/usage/useResetCountdownClock'
import { localUsageDayKey } from '../../../../../shared/agent-usage/analytics/usage-billing-time-window'
import { SkillUsageStatsPane } from '../skill-stats/SkillUsageStatsPane'
import { useTokenUsageBreakdownData } from '../token-usage-breakdown/use-token-usage-breakdown-data'
import { rateLimitsToUsageLimitGroups } from '../t3-code/usage-limits'
import { UsageLogPane } from '../UsageLogPane'
import { UsageTrackingControls } from '../UsageTrackingControls'
import { useUsageOverviewData } from '../use-usage-overview-data'
import { buildKettuUsageViewModel } from './kettu-usage-model'
import { KETTU_PROVIDER_ORDER } from './kettu-usage-palette'
import type {
  KettuUsageFilters,
  KettuUsageMetric,
  KettuUsageSubView,
  KettuUsageTab
} from './kettu-usage-types'
import { UsageActivityHeatmapCard } from './UsageActivityHeatmapCard'
import { UsageBillingBreakdownSection } from './UsageBillingBreakdownSection'
import { UsageBreakdownCard } from './UsageBreakdownCard'
import { UsageHeroTiles } from './UsageHeroTiles'
import { UsageKpiTotalsRow } from './UsageKpiTotalsRow'
import { UsagePageHeader } from './UsagePageHeader'
import { UsageQuotaTabView } from './UsageQuotaTabView'
import { UsageStickyFilterBar } from './UsageStickyFilterBar'
import { UsageTimeOfDayCard } from './UsageTimeOfDayCard'
import { UsageTrendChartCard } from './UsageTrendChartCard'

function initialCustomStart(): string {
  const now = new Date()
  return localUsageDayKey(new Date(now.getFullYear(), now.getMonth(), 1))
}

export default function KettuUsagePage(): React.JSX.Element {
  const t = useTranslate()
  const [tab, setTab] = useState<KettuUsageTab>('usage')
  const [subView, setSubView] = useState<KettuUsageSubView>('overview')
  const [metric, setMetric] = useState<KettuUsageMetric>('tokens')
  const [stuck, setStuck] = useState(false)
  const [refreshingLimits, setRefreshingLimits] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [filters, setFilters] = useState<KettuUsageFilters>(() => ({
    range: '30d',
    billingSource: 'all',
    billingEntityKey: 'all',
    agent: 'all',
    model: null,
    scope: 'all',
    customStart: initialCustomStart(),
    customEnd: localUsageDayKey(new Date())
  }))

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const providerSelection = useMemo(
    () => (filters.agent === 'all' ? 'all' : filters.agent),
    [filters.agent]
  )
  const overviewData = useUsageOverviewData(
    providerSelection,
    metric === 'cost' ? 'cost' : 'tokens'
  )
  const breakdownProviders = useMemo(
    () => (filters.agent === 'all' ? KETTU_PROVIDER_ORDER : [filters.agent]),
    [filters.agent]
  )
  const logData = useTokenUsageBreakdownData(breakdownProviders, filters.scope)

  const localRateLimits = useAppStore((s) => s.rateLimits)
  const refreshRateLimits = useAppStore((s) => s.refreshRateLimits)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const ownerUsage = useOwnerUsageRateLimits(localRateLimits)
  const quotaGroups = useMemo(
    () => rateLimitsToUsageLimitGroups(ownerUsage.rateLimits, t),
    [ownerUsage.rateLimits, t]
  )
  const quotaNow = useResetCountdownClock(
    useMemo(
      () => quotaGroups.flatMap((group) => group.windows.map((win) => win.resetsAt)),
      [quotaGroups]
    )
  )

  // Keep store range & scope synced with page filter state so Rust scanner & overview align.
  const syncedRange =
    filters.range === 'today'
      ? '24h'
      : filters.range === '7d' || filters.range === '30d' || filters.range === '90d'
        ? filters.range
        : 'all'
  const { setScopeForAll, setRangeForAll } = overviewData
  useEffect(() => {
    setScopeForAll(filters.scope)
    setRangeForAll(syncedRange)
  }, [filters.scope, setRangeForAll, setScopeForAll, syncedRange])

  useEffect(() => {
    const root = scrollRef.current
    const target = sentinelRef.current
    if (!root || !target || typeof IntersectionObserver === 'undefined') {
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry) {
          setStuck(
            !entry.isIntersecting &&
              entry.boundingClientRect.top <= root.getBoundingClientRect().top + 1
          )
        }
      },
      { root, threshold: 0 }
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [])

  const effectiveNow = logData.updatedAt ?? now
  const viewModel = useMemo(
    () =>
      buildKettuUsageViewModel({
        overview: overviewData.selectedOverview,
        modelRows: overviewData.modelRows,
        hourly: overviewData.hourly,
        logRows: logData.rows,
        billingContext: logData.context,
        filters,
        now: effectiveNow
      }),
    [
      effectiveNow,
      filters,
      logData.context,
      logData.rows,
      overviewData.hourly,
      overviewData.modelRows,
      overviewData.selectedOverview
    ]
  )

  const handleFiltersChange = (patch: Partial<KettuUsageFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }))
    setNow(Date.now())
  }

  const handleClearDrill = () => {
    setFilters((prev) => ({
      ...prev,
      billingSource: 'all',
      billingEntityKey: 'all',
      agent: 'all',
      model: null
    }))
  }

  const isBusy = tab === 'quota' ? refreshingLimits : overviewData.isScanning || logData.busy
  const handleRefresh = () => {
    setNow(Date.now())
    if (tab === 'quota') {
      setRefreshingLimits(true)
      void Promise.resolve((ownerUsage.refreshRemote ?? refreshRateLimits)()).finally(() => {
        setNow(Date.now())
        setRefreshingLimits(false)
      })
      return
    }
    overviewData.refresh()
    logData.refresh()
  }

  const handleManageAccounts = () => openSettingsPage()

  const dateSpanLabel =
    viewModel.window.startDay === viewModel.window.endDay
      ? viewModel.window.startDay
      : `${viewModel.window.startDay} – ${viewModel.window.endDay}`
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  return (
    <div
      data-tavro-usage-page=""
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <div ref={scrollRef} className="tavro-u-scroll scrollbar-sleek">
        <UsagePageHeader
          tab={tab}
          subView={subView}
          isBusy={isBusy}
          onSubViewChange={setSubView}
          onRefresh={handleRefresh}
        />

        <UsageHeroTiles
          tab={tab}
          heroTile={viewModel.heroTile}
          quotaGroups={quotaGroups}
          now={quotaNow}
          onSelectTab={setTab}
        />

        <div ref={sentinelRef} aria-hidden="true" className="mt-3 h-px" />

        {tab === 'usage' ? (
          <UsageStickyFilterBar
            stuck={stuck}
            filters={filters}
            dateSpanLabel={dateSpanLabel}
            providerOptions={viewModel.billing.providerOptions}
            onFiltersChange={handleFiltersChange}
            onClearDrill={handleClearDrill}
          />
        ) : null}

        <div className="tavro-u-pad pt-2 pb-12">
          {tab === 'quota' ? (
            <UsageQuotaTabView
              groups={quotaGroups}
              now={quotaNow}
              onManageAccounts={handleManageAccounts}
              onInspectProviderUsage={(agent) => {
                setTab('usage')
                setSubView('overview')
                handleFiltersChange({
                  agent,
                  billingSource: 'subscription',
                  billingEntityKey: 'all'
                })
              }}
            />
          ) : subView === 'log' ? (
            <UsageLogPane providers={breakdownProviders} scope={filters.scope} />
          ) : subView === 'skills' ? (
            <SkillUsageStatsPane />
          ) : (
            <div className="tavro-u-bento">
              {overviewData.allProvidersKnown && !overviewData.overview.hasAnyEnabledProvider ? (
                <div
                  className="tavro-u-card tavro-u-span-12 px-4 py-3.5"
                  data-kettu-tracking-prompt=""
                >
                  <UsageTrackingControls data={overviewData} />
                </div>
              ) : null}
              <UsageKpiTotalsRow kpis={viewModel.kpis} metric={metric} onSelectMetric={setMetric} />
              <UsageTrendChartCard
                unit={viewModel.trend.unit}
                bars={viewModel.trend.bars}
                seriesIds={viewModel.trend.seriesIds}
                seriesTotals={viewModel.trend.seriesTotals}
                metric={metric}
              />
              <UsageBreakdownCard
                breakdown={viewModel.breakdown}
                metric={metric}
                selectedModel={filters.model}
                selectedBillingKey={filters.billingEntityKey}
                selectedAgent={filters.agent}
                onDrillModel={(model) => handleFiltersChange({ model })}
                onDrillBilling={(billingEntityKey) => handleFiltersChange({ billingEntityKey })}
                onDrillAgent={(agent) => handleFiltersChange({ agent })}
              />
              <UsageActivityHeatmapCard heatmap={viewModel.heatmap} />
              <UsageTimeOfDayCard
                timeOfDay={viewModel.timeOfDay}
                metric={metric}
                rangeLabel={dateSpanLabel}
              />
              <UsageBillingBreakdownSection
                billing={viewModel.billing}
                billingSource={filters.billingSource}
                billingEntityKey={filters.billingEntityKey}
                rangeLabel={dateSpanLabel}
                now={effectiveNow}
                onSelectSource={(billingSource) =>
                  handleFiltersChange({ billingSource, billingEntityKey: 'all' })
                }
                onSelectEntity={(billingEntityKey) => handleFiltersChange({ billingEntityKey })}
              />
              <footer className="tavro-u-span-12 flex flex-wrap items-center gap-2 pt-2 text-xs text-muted-foreground">
                <Info className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {t(
                    'kettuUsage.footer.note',
                    'Estimated costs use configured model pricing; subscription plans show account-attributed tokens separately from API channels.'
                  )}
                </span>
                <span className="ml-auto tabular-nums">{timeZone}</span>
              </footer>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
