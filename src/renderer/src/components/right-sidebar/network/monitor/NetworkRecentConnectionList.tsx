import { ChevronRight, Globe } from 'lucide-react'
import { useState } from 'react'
import type { NetworkRecentConnection } from '../../../../../../shared/security/network-monitor-types'
import type { TerminalAgent } from '../../../../../../shared/agent-status/identity/terminal-agent'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { cn } from '@/lib/class-names'
import { NetworkConnectionDetail } from './NetworkConnectionDetail'
import {
  connectionRowKey,
  formatRegionWithCode,
  NETWORK_AGENT_LABELS,
  NETWORK_ROUTE_LABELS,
  regionNameFromCode
} from './network-monitor-format'

const ROUTE_BAR: Record<NetworkRecentConnection['routeType'], string> = {
  proxied: 'bg-status-success',
  direct: 'bg-status-warning',
  blocked: 'bg-destructive'
}

export function NetworkRecentConnectionList({
  connections
}: {
  connections: readonly NetworkRecentConnection[]
}): React.JSX.Element {
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  if (connections.length === 0) {
    return (
      <p className="px-4 py-3 text-xs text-muted-foreground" data-network-recent-empty="">
        还没有连接记录
      </p>
    )
  }

  return (
    <ul className="flex flex-col gap-0.5 px-2 pb-3" data-network-recent-list="">
      {connections.map((item) => {
        const key = connectionRowKey(item)
        const expanded = expandedKey === key
        const regionName = regionNameFromCode(item.countryCode)
        const regionTitle = `出口地区：${formatRegionWithCode(item.countryCode)}`
        return (
          <li
            key={key}
            data-network-connection=""
            data-route={item.routeType}
            data-expanded={expanded ? 'true' : 'false'}
            className="rounded-md transition-colors duration-150 data-[expanded=true]:bg-accent/50"
          >
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={`${item.domain}，${NETWORK_AGENT_LABELS[item.agent]}，${NETWORK_ROUTE_LABELS[item.routeType]}，${regionName}，共 ${item.count} 次`}
              title={`${item.domain} · ${NETWORK_ROUTE_LABELS[item.routeType]}`}
              onClick={() => setExpandedKey((current) => (current === key ? null : key))}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight
                size={11}
                aria-hidden
                className={cn(
                  'shrink-0 text-muted-foreground transition-transform duration-200 ease-out motion-reduce:transition-none',
                  expanded && 'rotate-90'
                )}
              />
              <span
                aria-hidden
                className={cn('h-4 w-[2px] shrink-0 rounded-full', ROUTE_BAR[item.routeType])}
              />
              <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
                {item.agent === 'other' ? (
                  <Globe size={13} aria-hidden />
                ) : (
                  <AgentIcon agent={item.agent as TerminalAgent} size={14} />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-2xs text-foreground">
                {item.domain}
              </span>
              <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-3xs font-medium text-muted-foreground tabular-nums">
                ×{item.count}
              </span>
              <span
                title={regionTitle}
                className="max-w-16 shrink-0 truncate text-3xs font-medium text-muted-foreground"
              >
                {regionName}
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
