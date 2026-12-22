import { RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ModelPricingDialogTrigger } from '../model-pricing/ModelPricingDialogTrigger'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Toggle, ToggleGroup } from './UsageToggleGroup'
import { UsageEnvironmentFilter, UsageProviderFilter } from './UsageFilters'
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator
} from './WorkspaceBreadcrumb'
import type { usageModalIssues } from './usage-environment-issues'
import type { UsageProviderKind } from './usage-view-types'
import { useUsageMessages } from './usage-messages'
import {
  USAGE_METRIC_OPTIONS as METRICS,
  USAGE_WINDOW_OPTIONS as WINDOWS,
  type UsageMetricTab
} from './usage-modal-options'

export function T3UsageModalHeader({
  tab,
  selectedRange,
  environmentLabel,
  environmentSelected,
  issues,
  hiddenProviders,
  showingLimits,
  showingCustomPane,
  hideRefresh,
  isRefreshing,
  canRefresh,
  onEnvironmentSelectedChange,
  onHiddenProvidersChange,
  onSelectWindow,
  onSelectMetric,
  onRefresh,
  onClose
}: {
  readonly tab: UsageMetricTab
  readonly selectedRange: string
  readonly environmentLabel: string
  readonly environmentSelected: boolean
  readonly issues: ReturnType<typeof usageModalIssues>
  readonly hiddenProviders: readonly UsageProviderKind[]
  readonly showingLimits: boolean
  readonly showingCustomPane: boolean
  readonly hideRefresh: boolean
  readonly isRefreshing: boolean
  readonly canRefresh: boolean
  readonly onEnvironmentSelectedChange: (selected: boolean) => void
  readonly onHiddenProvidersChange: (next: readonly UsageProviderKind[]) => void
  readonly onSelectWindow: (value: string) => void
  readonly onSelectMetric: (value: string) => void
  readonly onRefresh: () => void
  readonly onClose: () => void
}): React.JSX.Element {
  const gt = useUsageMessages()
  const refreshButton = hideRefresh ? null : (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="t3-usage-icon-button"
      onClick={onRefresh}
      disabled={isRefreshing || (!showingLimits && !canRefresh)}
      aria-busy={isRefreshing}
      aria-label={gt(showingLimits ? 'Refresh limits' : 'Refresh usage')}
    >
      <RefreshCw className={isRefreshing ? 'size-4 animate-spin' : 'size-4'} />
    </Button>
  )

  return (
    <header className="@container/usage-header flex min-h-12 shrink-0 items-center gap-1 border-b ps-5 pe-2">
      <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 @4xl/usage-header:flex">
        <WorkspaceBreadcrumb ariaLabel={gt('Usage breadcrumb')} className="min-w-0">
          <WorkspaceBreadcrumbItem>
            <h1>{gt('Usage')}</h1>
          </WorkspaceBreadcrumbItem>
          <WorkspaceBreadcrumbSeparator />
          <WorkspaceBreadcrumbItem className="min-w-10 shrink">
            <UsageEnvironmentFilter
              label={environmentLabel}
              selected={environmentSelected}
              onChange={onEnvironmentSelectedChange}
              issues={issues}
            />
          </WorkspaceBreadcrumbItem>
          <WorkspaceBreadcrumbSeparator />
          <WorkspaceBreadcrumbItem current className="min-w-10">
            <UsageProviderFilter
              hiddenProviders={new Set(hiddenProviders)}
              onChange={onHiddenProvidersChange}
            />
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <div className="ms-auto hidden shrink-0 items-center justify-end gap-2 @4xl/usage-header:flex">
          {!showingLimits && !showingCustomPane && (
            <ToggleGroup
              aria-label={gt('Usage period')}
              value={[selectedRange]}
              onValueChange={(next) => {
                if (next[0]) {
                  onSelectWindow(next[0])
                }
              }}
            >
              {WINDOWS.map((o) => (
                <Toggle key={o.value} value={o.value}>
                  {gt(o.label)}
                </Toggle>
              ))}
            </ToggleGroup>
          )}
          <ToggleGroup
            aria-label={gt('Usage metric')}
            value={[tab]}
            onValueChange={(next) => {
              if (next[0]) {
                onSelectMetric(next[0])
              }
            }}
          >
            {METRICS.map((o) => (
              <Toggle key={o.value} value={o.value}>
                {gt(o.label)}
              </Toggle>
            ))}
          </ToggleGroup>
          {refreshButton}
        </div>
        <div className="ms-auto flex shrink-0 items-center justify-end gap-1 @4xl/usage-header:hidden">
          {!showingLimits && !showingCustomPane && (
            <Select value={selectedRange} onValueChange={onSelectWindow}>
              <SelectTrigger
                size="xs"
                className="w-auto min-w-0 border-0 bg-transparent px-2 text-sm shadow-none"
                aria-label={gt('Usage period')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end" position="popper">
                {WINDOWS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {gt(o.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={tab} onValueChange={onSelectMetric}>
            <SelectTrigger
              size="xs"
              className="w-auto min-w-0 border-0 bg-transparent px-2 text-sm shadow-none"
              aria-label={gt('Usage metric')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" position="popper">
              {METRICS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {gt(o.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {refreshButton}
        </div>
      </div>
      <ModelPricingDialogTrigger />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="t3-usage-icon-button"
        onClick={onClose}
        aria-label={gt('Close')}
      >
        <X className="size-4" />
      </Button>
    </header>
  )
}
