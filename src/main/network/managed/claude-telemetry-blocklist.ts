import type { TrackedNetworkEntry } from './network-monitor'
import { hostMatches } from './network-policy'

export const CLAUDE_TELEMETRY_BLOCKED_HOSTS = [
  'statsig.anthropic.com',
  'event-logging.anthropic.com',
  'o1158394.ingest.sentry.io',
  'o1158394.ingest.us.sentry.io',
  'datadoghq.com',
  'datadoghq.eu'
] as const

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
