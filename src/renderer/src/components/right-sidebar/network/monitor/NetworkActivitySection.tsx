import { ChevronRight, RotateCw, SlidersHorizontal } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { NetworkActivityDomainRow } from './NetworkActivityDomainRow'
import { NetworkActivityFilterMenu } from './NetworkActivityFilterMenu'
import { NetworkAgentGlyph } from './NetworkAgentGlyph'
import { NetworkLiveSparkline } from './NetworkLiveSparkline'
import { formatTrafficBytes, NETWORK_AGENT_LABELS } from './network-monitor-format'
import { agentRouteMode, agentSubtitleKind } from './network-monitor-presentation'
import type {
  ActivityListModel,
  NetworkActivityFilter,
  NetworkActivitySort
} from './network-monitor-state'

export function NetworkActivitySection({
  model,
  showLiveCurves,
  disconnected,
  sortBy,
  filterBy,
  onSortChange,
  onFilterChange,
  loadError,
  onRetry
}: {
  model: ActivityListModel
  showLiveCurves: boolean
  disconnected: boolean
  sortBy: NetworkActivitySort
  filterBy: NetworkActivityFilter
  onSortChange: (sort: NetworkActivitySort) => void
  onFilterChange: (filter: NetworkActivityFilter) => void
  loadError: boolean
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [expandedApps, setExpandedApps] = useState<ReadonlySet<string>>(() => new Set())
  const [expandedDomainKey, setExpandedDomainKey] = useState<string | null>(null)
  const [filterMenuOpen, setFilterMenuOpen] = useState(false)
  const filterBtnRef = useRef<HTMLButtonElement | null>(null)

  const toggleApp = (appId: string): void => {
    setExpandedApps((prev) => {
      const next = new Set(prev)
      if (next.has(appId)) {
        next.delete(appId)
      } else {
        next.add(appId)
      }
      return next
    })
  }

  const hasCustomFilterOrSort = sortBy !== 'default' || filterBy !== 'all'

  return (
    <section className="flex flex-col pb-3" data-network-activity-section="">
      <div className="relative flex items-center justify-between px-5 pt-4 pb-2 @max-[335px]:px-3.5">
        <h2 className="text-[15.5px] font-semibold leading-5 text-[var(--network-text-primary)]">
          {t('components.rightSidebar.network.appActivityTitle', 'App activity')}
        </h2>
        <button
          ref={filterBtnRef}
          type="button"
          aria-expanded={filterMenuOpen}
          aria-label={t('components.rightSidebar.network.sortAndFilter', 'Sort and filter')}
          title={t('components.rightSidebar.network.sortAndFilter', 'Sort and filter')}
          data-network-activity-filter-toggle=""
          onClick={() => setFilterMenuOpen((open) => !open)}
          className={cn(
            'relative grid size-7 place-items-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            (filterMenuOpen || hasCustomFilterOrSort) &&
              'bg-[var(--network-hover)] text-[var(--network-text-primary)]'
          )}
        >
          <SlidersHorizontal size={14.5} aria-hidden />
          {hasCustomFilterOrSort && (
            <span
              aria-hidden
              className="absolute top-1 right-1 size-1.5 rounded-full bg-[var(--network-status-ok-dot)]"
            />
          )}
        </button>

        <NetworkActivityFilterMenu
          open={filterMenuOpen}
          toggleRef={filterBtnRef}
          sortBy={sortBy}
          filterBy={filterBy}
          onSortChange={onSortChange}
          onFilterChange={onFilterChange}
          onClose={() => setFilterMenuOpen(false)}
        />
      </div>

      <div
        className={cn(
          showLiveCurves ? 'network-service-grid' : 'network-service-grid-no-spark',
          'px-5 pb-1.5 text-[11.5px] font-normal text-[var(--network-text-secondary)] @max-[335px]:px-3.5'
        )}
        data-network-list-header=""
      >
        <span className="col-span-2">{t('components.rightSidebar.network.colApp', 'App')}</span>
        {showLiveCurves && (
          <span className="text-center">
            {t('components.rightSidebar.network.colLiveTraffic', 'Live traffic')}
          </span>
        )}
        <span className="text-right">
          {t('components.rightSidebar.network.colLatency', 'Latency')}
        </span>
      </div>

      {loadError && model.totalVisibleCount === 0 ? (
        <div
          className="flex flex-col items-start gap-2 px-5 py-4 text-[12px] text-[var(--network-text-secondary)] @max-[335px]:px-3.5"
          data-network-activity-error=""
        >
          <span>
            {t(
              'components.rightSidebar.network.activityLoadFailed',
              'Unable to load activity data'
            )}
          </span>
          <button
            type="button"
            onClick={onRetry}
            data-network-activity-retry=""
            className="inline-flex h-7 items-center gap-1.5 rounded-[7px] border border-[var(--network-divider)] px-2.5 text-[12px] font-medium text-[var(--network-text-primary)] transition-colors hover:bg-[var(--network-hover)]"
          >
            <RotateCw size={12} aria-hidden />
            <span>{t('components.rightSidebar.network.retryAction', 'Retry')}</span>
          </button>
        </div>
      ) : model.totalVisibleCount === 0 ? (
        <p
          className="px-5 py-4 text-[12px] text-[var(--network-text-secondary)] @max-[335px]:px-3.5"
          data-network-recent-empty=""
        >
          {t('components.rightSidebar.network.noAppActivity', 'No app activity yet')}
        </p>
      ) : (
        <ul className="flex flex-col px-3 @max-[335px]:px-1.5" data-network-agent-list="">
          {model.groups.map((group) => {
            const { agent, restriction, children } = group
            const routeMode = agentRouteMode(agent)
            const subtitleKind = agentSubtitleKind(agent)
            const label = NETWORK_AGENT_LABELS[agent.agent]
            const hasChildren = children.length > 0
            const isExpanded = hasChildren && expandedApps.has(group.id)
            const isBlocked = restriction === 'blocked'
            const isPartial = restriction === 'partial'

            const subtitle =
              subtitleKind === 'own-ip'
                ? t('components.rightSidebar.network.yourOwnIp', 'Your own IP')
                : subtitleKind === 'bytes'
                  ? formatTrafficBytes(agent.bytesTotal)
                  : null

            const latencyDisplay =
              !disconnected && !isBlocked && typeof agent.latencyMs === 'number'
                ? t('components.rightSidebar.network.milliseconds', '{{value}} ms', {
                    value: agent.latencyMs
                  })
                : '—'

            const rowContent = (
              <>
                <span className="grid size-7 place-items-center rounded-[7px]">
                  <NetworkAgentGlyph agent={agent.agent} size={21} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-[13.5px] font-medium leading-[18px] text-[var(--network-text-primary)]">
                      {label}
                    </span>
                    {hasChildren && (
                      <ChevronRight
                        size={12.5}
                        className={cn(
                          'shrink-0 text-[var(--network-text-secondary)] transition-transform duration-160 motion-reduce:transition-none',
                          isExpanded && 'rotate-90'
                        )}
                        aria-hidden
                      />
                    )}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    {subtitle && (
                      <span
                        className={cn(
                          'truncate text-[11.5px] leading-4 tabular-nums',
                          routeMode === 'self-ip'
                            ? 'text-[var(--network-warn-text)]'
                            : 'text-[var(--network-text-secondary)]'
                        )}
                      >
                        {subtitle}
                      </span>
                    )}
                    {isPartial && (
                      <span
                        data-network-app-partial=""
                        className="shrink-0 rounded bg-[var(--network-warn-bg)] px-1 py-0.5 text-[10px] font-medium leading-none text-[var(--network-warn-text)]"
                      >
                        {t(
                          'components.rightSidebar.network.rowPartiallyRestricted',
                          'Partially restricted'
                        )}
                      </span>
                    )}
                  </span>
                </span>
                {showLiveCurves && (
                  <NetworkLiveSparkline
                    seriesId={group.id}
                    blocked={isBlocked}
                    disconnected={disconnected}
                    label={t('components.rightSidebar.network.activity', '{{name}} activity', {
                      name: label
                    })}
                  />
                )}
                <span
                  data-network-agent-latency=""
                  className="justify-self-end whitespace-nowrap text-[12.5px] tabular-nums text-[var(--network-text-secondary)]"
                >
                  {latencyDisplay}
                </span>
              </>
            )

            return (
              <li
                key={group.id}
                data-network-agent={agent.agent}
                data-route-mode={routeMode}
                data-restriction={restriction}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-label={
                      isExpanded
                        ? t(
                            'components.rightSidebar.network.collapseAppDomains',
                            'Collapse domains for {{name}}',
                            { name: label }
                          )
                        : t(
                            'components.rightSidebar.network.expandAppDomains',
                            'Expand domains for {{name}}',
                            { name: label }
                          )
                    }
                    data-network-agent-expand={agent.agent}
                    onClick={() => toggleApp(group.id)}
                    className={cn(
                      showLiveCurves ? 'network-service-grid' : 'network-service-grid-no-spark',
                      'min-h-[54px] w-full rounded-[8px] px-2 py-1.5 text-left transition-colors duration-120 hover:bg-[var(--network-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                    )}
                  >
                    {rowContent}
                  </button>
                ) : (
                  <div
                    className={cn(
                      showLiveCurves ? 'network-service-grid' : 'network-service-grid-no-spark',
                      'min-h-[54px] rounded-[8px] px-2 py-1.5 transition-colors duration-120 hover:bg-[var(--network-hover)]'
                    )}
                  >
                    {rowContent}
                  </div>
                )}

                {hasChildren && (
                  <div
                    className={cn(
                      'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
                      isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                    )}
                  >
                    <div className="overflow-hidden">
                      {isExpanded && (
                        <ul
                          className="flex flex-col pb-1"
                          data-network-agent-children={agent.agent}
                        >
                          {children.map((item) => {
                            const key = `${item.agent}|${item.domain}|${item.routeType}`
                            return (
                              <NetworkActivityDomainRow
                                key={key}
                                item={item}
                                indented
                                showLiveCurves={showLiveCurves}
                                disconnected={disconnected}
                                expanded={expandedDomainKey === key}
                                onToggleExpand={() =>
                                  setExpandedDomainKey((curr) => (curr === key ? null : key))
                                }
                              />
                            )
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </li>
            )
          })}

          {model.unattributedConnections.map((item) => {
            const key = `${item.agent}|${item.domain}|${item.routeType}`
            return (
              <NetworkActivityDomainRow
                key={key}
                item={item}
                indented={false}
                showLiveCurves={showLiveCurves}
                disconnected={disconnected}
                expanded={expandedDomainKey === key}
                onToggleExpand={() => setExpandedDomainKey((curr) => (curr === key ? null : key))}
              />
            )
          })}
        </ul>
      )}
    </section>
  )
}
