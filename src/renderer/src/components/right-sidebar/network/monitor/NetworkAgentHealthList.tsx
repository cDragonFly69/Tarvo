import type {
  NetworkAgentMetrics,
  NetworkMonitorAgentId
} from '../../../../../../shared/security/network-monitor-types'
import type { TerminalAgent } from '../../../../../../shared/agent-status/identity/terminal-agent'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { cn } from '@/lib/class-names'
import { formatTrafficSubtitle, NETWORK_AGENT_LABELS } from './network-monitor-format'

const HEALTH_SEGMENTS = 10
const SEGMENT_SLOTS = Array.from({ length: HEALTH_SEGMENTS }, (_, index) => index)

function iconAgentFor(agent: NetworkMonitorAgentId): TerminalAgent | null {
  if (agent === 'other') {
    return null
  }
  return agent as TerminalAgent
}

export function NetworkAgentHealthList({
  agents
}: {
  agents: readonly NetworkAgentMetrics[]
}): React.JSX.Element {
  return (
    <ul className="flex flex-col gap-1 px-3 py-2" data-network-agent-list="">
      {agents.map((entry) => {
        const online = entry.bytesTotal > 0
        const iconAgent = iconAgentFor(entry.agent)
        return (
          <li
            key={entry.agent}
            data-network-agent={entry.agent}
            className="flex items-center gap-2 rounded-md px-1.5 py-1.5"
          >
            <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
              {iconAgent ? (
                <AgentIcon agent={iconAgent} size={16} />
              ) : (
                <span className="size-2 rounded-full bg-muted-foreground/50" aria-hidden />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-xs font-medium text-foreground">
                {NETWORK_AGENT_LABELS[entry.agent]}
              </span>
              <span className="truncate text-2xs text-muted-foreground tabular-nums">
                {formatTrafficSubtitle(entry.bytesTotal)}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              <span
                className="flex items-end gap-[2px]"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={HEALTH_SEGMENTS}
                aria-valuenow={entry.healthSegments}
                aria-label={`${NETWORK_AGENT_LABELS[entry.agent]} 网络健康`}
              >
                {SEGMENT_SLOTS.map((slot) => (
                  <span
                    key={slot}
                    className={cn(
                      'h-2.5 w-[3px] rounded-[1px] transition-colors duration-300',
                      online && slot < entry.healthSegments
                        ? 'bg-status-success'
                        : 'bg-muted-foreground/20'
                    )}
                  />
                ))}
              </span>
              <span className="flex items-center gap-1.5 text-3xs tabular-nums">
                <span
                  className={cn(
                    entry.blockedCount > 0
                      ? 'font-medium text-destructive'
                      : 'text-muted-foreground/60'
                  )}
                >
                  拦截 {entry.blockedCount}
                </span>
                <span
                  className={cn(
                    entry.directCount > 0
                      ? 'font-medium text-status-warning'
                      : 'text-muted-foreground/60'
                  )}
                >
                  直连 {entry.directCount}
                </span>
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
