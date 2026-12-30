import type { TrackedNetworkEntry } from './network-monitor'
import { hostMatches } from './network-policy'
import {
  ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS,
  CLAUDE_TELEMETRY_BLOCKED_HOSTS
} from '../../../shared/network/claude-telemetry-hosts'

export { ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS, CLAUDE_TELEMETRY_BLOCKED_HOSTS }

export function isClaudeTelemetryHost(host: string): boolean {
  return hostMatches(host, CLAUDE_TELEMETRY_BLOCKED_HOSTS)
}

export function isTelemetryBlockedForSource(source: string, host: string): boolean {
  if (hostMatches(host, ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS)) {
    return true
  }
  return source === 'claude' && hostMatches(host, CLAUDE_TELEMETRY_BLOCKED_HOSTS)
}

export function shouldBlockManagedConnection(
  entry: TrackedNetworkEntry,
  blockClaudeTelemetry?: () => boolean
): boolean {
  if (
    entry.route !== 'blocked' &&
    (blockClaudeTelemetry ? blockClaudeTelemetry() : true) &&
    isTelemetryBlockedForSource(entry.source, entry.host)
  ) {
    entry.route = 'blocked'
  }
  return entry.route === 'blocked'
}
