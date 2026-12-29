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
      <p className="px-3 py-3 text-2xs text-muted-foreground" data-network-recent-empty="">
        {t('components.rightSidebar.network.noConnections', 'No connections yet')}
      </p>
    )
  }

  return (
    <ul className="flex flex-col px-1.5 pb-1" data-network-recent-list="">
      {connections.map((item) => {
        const key = `${item.domain}|${item.routeType}`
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
              className="network-service-grid w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="relative grid size-7 place-items-center rounded-md bg-muted text-muted-foreground">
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
                <span className="truncate text-[13px] font-medium leading-[18px] text-foreground">
                  {friendlyServiceName(item.domain)}
                </span>
                <span className="truncate text-2xs leading-4 text-muted-foreground">
                  {subtitle}
                </span>
              </span>
              <NetworkActivitySparkline
                buckets={item.activityBuckets}
                routeMode={routeMode}
                label={t('components.rightSidebar.network.activity', '{{name}} activity', {
                  name: friendlyServiceName(item.domain)
                })}
              />
              <span className="justify-self-end whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                {typeof item.latencyMs === 'number'
                  ? t('components.rightSidebar.network.milliseconds', '{{value}} ms', {
                      value: item.latencyMs
                    })
                  : ''}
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
