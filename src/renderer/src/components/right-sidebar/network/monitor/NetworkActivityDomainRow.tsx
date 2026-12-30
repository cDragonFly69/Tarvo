import { Globe } from 'lucide-react'
import type { NetworkRecentConnection } from '../../../../../../shared/security/network-monitor-types'
import { isClaudeTelemetryDomain } from '../../../../../../shared/network/claude-telemetry-hosts'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { GitHubMark, NetworkAgentGlyph } from './NetworkAgentGlyph'
import { NetworkConnectionDetail } from './NetworkConnectionDetail'
import { NetworkLiveSparkline } from './NetworkLiveSparkline'
import {
  formatTrafficBytes,
  NETWORK_AGENT_LABELS,
  NETWORK_ROUTE_LABELS
} from './network-monitor-format'
import {
  connectionBadgeAgent,
  connectionNaturallyDirect,
  connectionOpenedBy,
  friendlyServiceName,
  isGitHubService
} from './network-monitor-presentation'

export function NetworkActivityDomainRow({
  item,
  indented,
  showLiveCurves,
  disconnected,
  expanded,
  onToggleExpand
}: {
  item: NetworkRecentConnection
  indented: boolean
  showLiveCurves: boolean
  disconnected: boolean
  expanded: boolean
  onToggleExpand: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const badge = connectionBadgeAgent(item)
  const direct = connectionNaturallyDirect(item)
  const openedBy = connectionOpenedBy(item)
  const bytes = item.bytesTotal ?? 0
  const subtitle =
    indented && bytes > 0
      ? formatTrafficBytes(bytes)
      : direct
        ? t('components.rightSidebar.network.naturallyDirect', 'Already direct')
        : t('components.rightSidebar.network.openedBy', 'Opened by {{source}}', {
            source: openedBy
          })
  const isBlocked = item.routeType === 'blocked'
  const isTelemetryFiltered =
    isBlocked && item.agent === 'claude' && isClaudeTelemetryDomain(item.domain)
  const title = isTelemetryFiltered
    ? `${item.domain} · ${t('components.rightSidebar.network.telemetryFiltered', 'Telemetry filtered')}`
    : `${item.domain} · ${NETWORK_ROUTE_LABELS[item.routeType]}`
  const seriesId = `domain:${item.agent}:${item.domain}:${item.routeType}`

  return (
    <li
      data-network-connection=""
      data-route={item.routeType}
      data-expanded={expanded ? 'true' : 'false'}
      data-indented={indented ? 'true' : 'false'}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`${friendlyServiceName(item.domain)}，${NETWORK_AGENT_LABELS[item.agent]}，${subtitle}`}
        title={title}
        onClick={onToggleExpand}
        className={cn(
          showLiveCurves ? 'network-service-grid' : 'network-service-grid-no-spark',
          'min-h-[46px] w-full rounded-[8px] py-1.5 text-left transition-colors duration-120 hover:bg-[var(--network-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          indented ? 'pl-8 pr-2' : 'px-2'
        )}
      >
        <span className="relative grid size-6 place-items-center rounded-[6px] bg-[var(--network-hover)] text-[var(--network-text-secondary)]">
          {isGitHubService(item.domain) ? (
            <GitHubMark size={14} />
          ) : (
            <Globe size={14} aria-hidden />
          )}
          {!indented && badge && (
            <span className="absolute -right-1 -bottom-1 flex size-2.5 items-center justify-center rounded-full bg-[var(--network-surface)] ring-1 ring-[var(--network-surface)]">
              <NetworkAgentGlyph agent={badge} size={10} />
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-medium leading-[17px] text-[var(--network-text-primary)]">
            {friendlyServiceName(item.domain)}
          </span>
          <span className="truncate text-[11.5px] leading-4 text-[var(--network-text-secondary)] tabular-nums">
            {subtitle}
          </span>
        </span>
        {showLiveCurves &&
          (isTelemetryFiltered ? (
            <span
              data-network-telemetry-filtered=""
              className="justify-self-center whitespace-nowrap text-[11px] font-medium text-[var(--network-text-secondary)]"
            >
              {t('components.rightSidebar.network.telemetryFiltered', 'Telemetry filtered')}
            </span>
          ) : (
            <NetworkLiveSparkline
              seriesId={seriesId}
              blocked={isBlocked}
              disconnected={disconnected}
              label={t('components.rightSidebar.network.activity', '{{name}} activity', {
                name: friendlyServiceName(item.domain)
              })}
            />
          ))}
        <span className="justify-self-end whitespace-nowrap text-[12.5px] tabular-nums text-[var(--network-text-secondary)]">
          {!disconnected && !isBlocked && typeof item.latencyMs === 'number'
            ? t('components.rightSidebar.network.milliseconds', '{{value}} ms', {
                value: item.latencyMs
              })
            : '—'}
        </span>
      </button>
      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
          expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        )}
      >
        <div className={cn('overflow-hidden', indented ? 'pl-8 pr-2' : 'px-2')}>
          {expanded && <NetworkConnectionDetail connection={item} />}
        </div>
      </div>
    </li>
  )
}
