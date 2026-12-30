import type { TrackedNetworkEntry } from './network-monitor'
import { hostMatches } from './network-policy'
import { CLAUDE_TELEMETRY_BLOCKED_HOSTS } from '../../../shared/network/claude-telemetry-hosts'

export { CLAUDE_TELEMETRY_BLOCKED_HOSTS }

export function isClaudeTelemetryHost(host: string): boolean {
  return hostMatches(host, CLAUDE_TELEMETRY_BLOCKED_HOSTS)
}

export function shouldBlockManagedConnection(
  entry: TrackedNetworkEntry,
  blockClaudeTelemetry?: () => boolean
): boolean {
  if (
    entry.route !== 'blocked' &&
    entry.source === 'claude' &&
    (blockClaudeTelemetry ? blockClaudeTelemetry() : true) &&
    isClaudeTelemetryHost(entry.host)
  ) {
    entry.route = 'blocked'
  }
  return entry.route === 'blocked'
}
