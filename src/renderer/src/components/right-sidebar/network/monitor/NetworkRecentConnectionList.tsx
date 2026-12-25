import { Globe } from 'lucide-react'
import { useState } from 'react'
import type { NetworkRecentConnection } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { NetworkConnectionDetail } from './NetworkConnectionDetail'
import { NETWORK_AGENT_LABELS, NETWORK_ROUTE_LABELS } from './network-monitor-format'
import { NetworkActivitySparkline } from './NetworkActivitySparkline'
import { GitHubMark, NetworkAgentGlyph } from './NetworkAgentGlyph'
import {
  activityOf,
  connectionBadgeAgent,
  connectionNaturallyDirect,
  connectionOpenedBy,
  friendlyServiceName,
  isGitHubService
} from './network-monitor-presentation'

export function NetworkRecentConnectionList({
  connections
}: {
  connections: readonly NetworkRecentConnection[]
}): React.JSX.Element {
  const t = useTranslate()
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  if (connections.length === 0) {
    return (
      <p className="px-3 py-3 text-[11px] text-muted-foreground" data-network-recent-empty="">
        {t('components.rightSidebar.network.noConnections', 'No connections yet')}
      </p>
    )
  }

  return (
    <ul className="flex flex-col border-t border-border pt-1 pb-3" data-network-recent-list="">
      {connections.map((item) => {
        const key = `${item.domain}|${item.agent}|${item.routeType}|${item.countryCode}`
        const expanded = expandedKey === key
        const badge = connectionBadgeAgent(item)
        const direct = connectionNaturallyDirect(item)
        const openedBy = connectionOpenedBy(item)
        const subtitle = direct
          ? t('components.rightSidebar.network.naturallyDirect', 'Already direct')
          : t('components.rightSidebar.network.openedBy', 'Opened by {{source}}', {
              source: openedBy
            })
        const title = `${item.domain} · ${NETWORK_ROUTE_LABELS[item.routeType]}`
        const routeMode =
          item.routeType === 'proxied' ? 'proxied' : item.routeType === 'direct' ? 'direct' : 'idle'
        return (
          <li
            key={key}
            data-network-connection=""
            data-route={item.routeType}
            data-expanded={expanded ? 'true' : 'false'}
          >
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={`${friendlyServiceName(item.domain)}，${NETWORK_AGENT_LABELS[item.agent]}，${subtitle}`}
              title={title}
              onClick={() => setExpandedKey((current) => (current === key ? null : key))}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="relative flex size-5 shrink-0 items-center justify-center text-muted-foreground">
                {isGitHubService(item.domain) ? (
                  <GitHubMark size={16} />
                ) : (
                  <Globe size={16} aria-hidden />
                )}
                {badge && (
                  <span className="absolute -right-1 -bottom-1 flex size-2.5 items-center justify-center rounded-full bg-background ring-1 ring-background">
                    <NetworkAgentGlyph agent={badge} size={10} />
                  </span>
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-xs font-semibold leading-4 text-foreground">
                  {friendlyServiceName(item.domain)}
                </span>
                <span className="truncate text-[11px] leading-4 text-muted-foreground">
                  {subtitle}
                </span>
              </span>
              <NetworkActivitySparkline
                buckets={activityOf(item.activityBuckets)}
                routeMode={routeMode}
                label={t('components.rightSidebar.network.activity', '{{name}} activity', {
                  name: friendlyServiceName(item.domain)
                })}
              />
              <span className="w-14 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                {typeof item.latencyMs === 'number' ? `${item.latencyMs} ms` : ''}
              </span>
            </button>
            <div
              className={cn(
                'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
                expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
              )}
            >
              <div className="overflow-hidden">
                <NetworkConnectionDetail connection={item} />
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
