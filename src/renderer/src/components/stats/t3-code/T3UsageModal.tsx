// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useOwnerUsageRateLimits } from '@/components/status-bar/usage/use-owner-usage-rate-limits'
import { useUsageOverviewData } from '../use-usage-overview-data'
import { UsageOverviewFeedback } from '../UsageOverviewFeedback'
import { UsageLogPane } from '../UsageLogPane'
import { TokenUsageBreakdownPane } from '../token-usage-breakdown/TokenUsageBreakdownPane'
import { SkillUsageStatsPane } from '../skill-stats/SkillUsageStatsPane'
import { AntigravityUsageNotice } from '../AntigravityUsageNotice'
import { UsageTrackingControls } from '../UsageTrackingControls'
import { UsageOverview } from './UsageOverview'
import { UsageLimitsPanel } from './UsageLimitsPanel'
import { rateLimitsToUsageLimitGroups, type UsageLimitProviderGroup } from './usage-limits'
import { WorkspacePageContainer } from './WorkspacePageContainer'
import { T3UsageModalHeader } from './T3UsageModalHeader'
import { PROVIDER_ORDER } from './usage-providers'
import type { UsageProviderKind } from './usage-view-types'
import { usageModalIssues } from './usage-environment-issues'
import { refreshUsageModalControls } from './usage-modal-refresh'
import { useUsageMessages } from './usage-messages'
import { isUsageMetricTab, isUsageWindowOption, type UsageMetricTab } from './usage-modal-options'

export type T3UsageModalTab = UsageMetricTab
export const OPEN_T3_USAGE_MODAL_EVENT = 'tavro:open-t3-usage-modal'
export function openT3UsageModal(tab?: T3UsageModalTab): void {
  window.dispatchEvent(
    new CustomEvent<{ tab?: T3UsageModalTab }>(OPEN_T3_USAGE_MODAL_EVENT, { detail: { tab } })
  )
}
export function T3UsageModalBody({
  tab,
  onTabChange,
  onClose,
  onManageProviders
}: {
  readonly tab: T3UsageModalTab
  readonly onTabChange: (next: T3UsageModalTab) => void
  readonly onClose: () => void
  readonly onManageProviders: (providerId?: UsageLimitProviderGroup['id']) => void
}): React.JSX.Element {
  const t = useTranslate()
  const gt = useUsageMessages()
  const [hiddenProviders, setHiddenProviders] = useState<readonly UsageProviderKind[]>([])
  const [environmentSelected, setEnvironmentSelected] = useState(true)
  const [limitsNow, setLimitsNow] = useState(() => Date.now())
  const [refreshingLimits, setRefreshingLimits] = useState(false)
  const visibleProviders = useMemo(
    () => new Set(PROVIDER_ORDER.filter((provider) => !hiddenProviders.includes(provider))),
    [hiddenProviders]
  )
  const data = useUsageOverviewData(visibleProviders, tab === 'tokens' ? 'tokens' : 'cost')
  const localRateLimits = useAppStore((s) => s.rateLimits)
  const refreshRateLimits = useAppStore((s) => s.refreshRateLimits)
  const statsHost = useAppStore((s) => s.statsHost)
  const hostName = useAppStore((s) =>
    s.statsHost.kind === 'environment'
      ? s.runtimeEnvironments.find(
          (e) => e.id === (s.statsHost.kind === 'environment' ? s.statsHost.environmentId : null)
        )?.name
      : undefined
  )
  const ownerUsage = useOwnerUsageRateLimits(localRateLimits)
  const groups = useMemo(
    () =>
      rateLimitsToUsageLimitGroups(ownerUsage.rateLimits, t).filter((group) =>
        visibleProviders.has(
          group.id === 'opencode-go' ? 'opencode' : (group.id as UsageProviderKind)
        )
      ),
    [ownerUsage.rateLimits, t, visibleProviders]
  )
  const showingLog = tab === 'log'
  const showingBreakdown = tab === 'breakdown'
  const showingSkills = tab === 'skills'
  const showingLimits = tab === 'limits'
  const showingCustomPane = showingLog || showingBreakdown || showingSkills
  const isRefreshing = showingLimits ? refreshingLimits : data.isScanning
  const initialized = useRef(false)
  useEffect(() => {
    if (initialized.current) {
      return
    }
    initialized.current = true
    data.setScopeForAll('all')
    data.setRangeForAll(
      data.selectedRange === 'all' || !data.selectedRange ? '30d' : data.selectedRange
    )
  }, [data])
  const selectWindow = (value: string) => {
    if (isUsageWindowOption(value)) {
      data.setRangeForAll(value)
    }
  }
  const selectMetric = (value: string) => {
    if (isUsageMetricTab(value)) {
      setLimitsNow(Date.now())
      onTabChange(value)
    }
  }
  const refresh = () =>
    refreshUsageModalControls({
      showingLimits,
      data,
      ownerUsage,
      refreshRateLimits,
      setLimitsNow,
      setRefreshingLimits
    })
  const showIssues = !showingLimits && !showingCustomPane
  const issues = usageModalIssues(data.overview.providers, showIssues, gt)
  const pageWidth = showingLog ? 'full' : showingBreakdown || showingSkills ? 'expanded' : 'wide'
  const showAntigravityNotice =
    environmentSelected &&
    !showingLimits &&
    !showingBreakdown &&
    !showingSkills &&
    visibleProviders.has('antigravity')
  const hideRefresh = showingCustomPane
  return (
    <div
      data-slot="t3-usage-modal"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground"
    >
      <T3UsageModalHeader
        tab={tab}
        selectedRange={data.selectedRange ?? '30d'}
        environmentLabel={
          statsHost.kind === 'local' ? gt('This device') : (hostName ?? statsHost.environmentId)
        }
        environmentSelected={environmentSelected}
        issues={issues}
        hiddenProviders={hiddenProviders}
        showingLimits={showingLimits}
        showingCustomPane={showingCustomPane}
        hideRefresh={hideRefresh}
        isRefreshing={isRefreshing}
        canRefresh={data.canRefresh}
        onEnvironmentSelectedChange={setEnvironmentSelected}
        onHiddenProvidersChange={setHiddenProviders}
        onSelectWindow={selectWindow}
        onSelectMetric={selectMetric}
        onRefresh={refresh}
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek" data-slot="t3-usage-scroll">
        <WorkspacePageContainer width={pageWidth} data-slot="t3-usage-page">
          {showAntigravityNotice ? (
            <AntigravityUsageNotice
              enabled={data.knownProviders.antigravity?.enabled}
              missingUsageEvents={
                data.selectedProviders.find((p) => p.id === 'antigravity')?.missingUsageEvents ?? 0
              }
              onEnable={() => data.enableProvider('antigravity')}
            />
          ) : null}
          {!environmentSelected ? (
            <p className="text-sm text-muted-foreground">
              {gt(
                showingLimits
                  ? 'Select an environment to see limits.'
                  : 'Select an environment to see usage.'
              )}
            </p>
          ) : showingLog ? (
            <UsageLogPane
              providers={data.selectedProviders.map((p) => p.id)}
              scope={data.selectedScope ?? 'all'}
            />
          ) : showingLimits ? (
            <UsageLimitsPanel
              groups={groups}
              now={limitsNow}
              onManageProviders={onManageProviders}
            />
          ) : showingBreakdown ? (
            <TokenUsageBreakdownPane
              providers={data.selectedProviders.map((p) => p.id)}
              scope={data.selectedScope ?? 'all'}
            />
          ) : showingSkills ? (
            <SkillUsageStatsPane />
          ) : (
            <>
              <UsageOverviewFeedback data={data} />
              {data.selectedRange === '24h' && data.hourlyUnavailable ? (
                <p className="text-sm text-muted-foreground">
                  {gt(
                    'Hourly distribution is unavailable for some sources; these records are excluded from the past 24 hours.'
                  )}
                </p>
              ) : null}
              {data.allProvidersKnown && !data.overview.hasAnyEnabledProvider ? (
                <UsageTrackingControls data={data} />
              ) : (
                !data.hasMixedFilters &&
                !data.hasOnlyUnreportedUsage && (
                  <UsageOverview
                    overview={data.selectedOverview}
                    days={data.trendDays}
                    hourly={data.hourly}
                    chartWindow={data.chartWindow}
                    metric={tab === 'tokens' ? 'tokens' : 'cost'}
                    modelRows={data.modelRows}
                    onMetricChange={onTabChange}
                    hideMetricToggle
                  />
                )
              )}
            </>
          )}
        </WorkspacePageContainer>
      </div>
    </div>
  )
}

export function T3UsageModalHost(): React.JSX.Element {
  const t = useTranslate()
  const popupRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<T3UsageModalTab>('cost')

  useEffect(() => {
    const onOpen = (event: Event): void => {
      const detail = (event as CustomEvent<{ tab?: T3UsageModalTab }>).detail
      if (detail?.tab) {
        setTab(detail.tab)
      }
      setOpen(true)
    }
    window.addEventListener(OPEN_T3_USAGE_MODAL_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_T3_USAGE_MODAL_EVENT, onOpen)
  }, [])

  const handleManageProviders = (providerId?: UsageLimitProviderGroup['id']): void => {
    setOpen(false)
    const state = useAppStore.getState()
    if (providerId === 'muse') {
      state.openSettingsTarget({ pane: 'agents', repoId: null, hostScope: { kind: 'local' } })
    } else {
      state.openSettingsTarget({
        pane: 'accounts',
        repoId: null,
        hostScope: { kind: 'local' },
        ...(providerId ? { sectionId: providerId } : {})
      })
    }
    state.openSettingsPage()
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        surface="opaque-panel"
        overlayClassName="t3-usage-backdrop"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          popupRef.current?.focus()
        }}
        ref={popupRef}
        className={`flex h-dvh w-full min-w-0 max-w-none flex-col overflow-hidden rounded-none border-0 bg-background shadow-none [-webkit-app-region:no-drag] sm:h-[min(60rem,calc(100dvh-3rem))] sm:w-[calc(100%-3rem)] sm:rounded-2xl sm:border sm:border-border sm:shadow-2xl/40 lg:h-[min(60rem,calc(100dvh-5rem))] lg:w-[calc(100%-5rem)] dark:sm:border-border dark:sm:shadow-2xl/40 ${tab === 'log' ? 'sm:max-w-[96rem]' : 'sm:max-w-[80rem]'}`}
      >
        <DialogTitle className="sr-only">
          {t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t(
            't3Usage.modalDescription',
            'Combined cost, token usage, and live provider quota limits.'
          )}
        </DialogDescription>
        {open ? (
          <T3UsageModalBody
            tab={tab}
            onTabChange={setTab}
            onClose={() => setOpen(false)}
            onManageProviders={handleManageProviders}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
