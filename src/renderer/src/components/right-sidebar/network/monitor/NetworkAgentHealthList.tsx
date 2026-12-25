import type { NetworkAgentMetrics } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { formatTrafficBytes, NETWORK_AGENT_LABELS } from './network-monitor-format'
import { NetworkActivitySparkline } from './NetworkActivitySparkline'
import { NetworkAgentGlyph } from './NetworkAgentGlyph'
import { activityOf, agentRouteMode, agentSubtitleKind } from './network-monitor-presentation'

function Latency({ value }: { value: number | null | undefined }): React.JSX.Element {
  return (
    <span className="w-14 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
      {typeof value === 'number' ? `${value} ms` : ''}
    </span>
  )
}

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
    <ul className="flex flex-col" data-network-agent-list="">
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
            className="flex items-center gap-2 px-3 py-1.5"
          >
            <span className="flex size-5 shrink-0 items-center justify-center">
              <NetworkAgentGlyph agent={entry.agent} size={18} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-xs font-semibold leading-4 text-foreground">
                {label}
              </span>
              {subtitle && (
                <span
                  className={
                    routeMode === 'self-ip'
                      ? 'truncate text-[11px] leading-4 text-amber-600 tabular-nums dark:text-amber-400'
                      : 'truncate text-[11px] leading-4 text-muted-foreground tabular-nums'
                  }
                >
                  {subtitle}
                </span>
              )}
            </span>
            <NetworkActivitySparkline
              buckets={activityOf(entry.activityBuckets)}
              routeMode={routeMode}
              label={t('components.rightSidebar.network.activity', '{{name}} activity', {
                name: label
              })}
            />
            <Latency value={entry.latencyMs} />
          </li>
        )
      })}
    </ul>
  )
}
