import type { NetworkAgentMetrics } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { formatTrafficBytes, NETWORK_AGENT_LABELS } from './network-monitor-format'
import { NetworkActivitySparkline } from './NetworkActivitySparkline'
import { NetworkAgentGlyph } from './NetworkAgentGlyph'
import { agentRouteMode, agentSubtitleKind } from './network-monitor-presentation'

export function NetworkAgentHealthList({
  agents
}: {
  agents: readonly NetworkAgentMetrics[]
}): React.JSX.Element | null {
  const t = useTranslate()
  if (agents.length === 0) {
    return null
  }
  return (
    <ul className="flex flex-col px-1.5" data-network-agent-list="">
      {agents.map((entry) => {
        const routeMode = agentRouteMode(entry)
        const subtitleKind = agentSubtitleKind(entry)
        const subtitle =
          subtitleKind === 'own-ip'
            ? t('components.rightSidebar.network.yourOwnIp', 'Your own IP')
            : subtitleKind === 'bytes'
              ? formatTrafficBytes(entry.bytesTotal)
              : null
        const label = NETWORK_AGENT_LABELS[entry.agent]
        return (
          <li
            key={entry.agent}
            data-network-agent={entry.agent}
            data-route-mode={routeMode}
            className="network-service-grid px-2 py-1.5"
          >
            <span className="grid size-7 place-items-center rounded-md bg-muted">
              <NetworkAgentGlyph agent={entry.agent} size={18} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[13px] font-medium leading-[18px] text-foreground [overflow-wrap:anywhere]">
                {label}
              </span>
              {subtitle && (
                <span
                  className={
                    routeMode === 'self-ip'
                      ? 'truncate text-2xs leading-4 text-status-warning-text tabular-nums'
                      : 'truncate text-2xs leading-4 text-muted-foreground tabular-nums'
                  }
                >
                  {subtitle}
                </span>
              )}
            </span>
            <NetworkActivitySparkline
              buckets={entry.activityBuckets}
              routeMode={routeMode}
              label={t('components.rightSidebar.network.activity', '{{name}} activity', {
                name: label
              })}
            />
            <span className="justify-self-end whitespace-nowrap text-xs tabular-nums text-muted-foreground">
              {typeof entry.latencyMs === 'number'
                ? t('components.rightSidebar.network.milliseconds', '{{value}} ms', {
                    value: entry.latencyMs
                  })
                : ''}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
