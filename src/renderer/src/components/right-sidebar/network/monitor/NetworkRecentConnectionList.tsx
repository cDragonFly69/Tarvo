import { Globe } from 'lucide-react'
import type { NetworkRecentConnection } from '../../../../../../shared/security/network-monitor-types'
import type { TerminalAgent } from '../../../../../../shared/agent-status/identity/terminal-agent'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { cn } from '@/lib/class-names'
import { NETWORK_AGENT_LABELS } from './network-monitor-format'

const ROUTE_BAR: Record<NetworkRecentConnection['routeType'], string> = {
  proxied: 'bg-status-success',
  direct: 'bg-status-warning',
  blocked: 'bg-destructive'
}

const ROUTE_LABEL: Record<NetworkRecentConnection['routeType'], string> = {
  proxied: '走代理',
  direct: '直连',
  blocked: '已拦截'
}

export function NetworkRecentConnectionList({
  connections
}: {
  connections: readonly NetworkRecentConnection[]
}): React.JSX.Element {
  if (connections.length === 0) {
    return (
      <p className="px-4 py-3 text-xs text-muted-foreground" data-network-recent-empty="">
        还没有连接记录
      </p>
    )
  }
  return (
    <ul className="flex flex-col gap-0.5 px-2 pb-3" data-network-recent-list="">
      {connections.map((item) => (
        <li
          key={`${item.domain}|${item.agent}|${item.routeType}|${item.countryCode}`}
          data-network-connection=""
          data-route={item.routeType}
          title={`${item.domain} · ${ROUTE_LABEL[item.routeType]}`}
          className="flex items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-accent/60"
        >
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
          <span
            aria-label={`${NETWORK_AGENT_LABELS[item.agent]} ${ROUTE_LABEL[item.routeType]}`}
            className="sr-only"
          >
            {ROUTE_LABEL[item.routeType]}
          </span>
          <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-3xs font-medium text-muted-foreground tabular-nums">
            ×{item.count}
          </span>
          <span className="w-5 shrink-0 text-right text-3xs font-medium text-muted-foreground">
            {item.countryCode || '--'}
          </span>
        </li>
      ))}
    </ul>
  )
}
