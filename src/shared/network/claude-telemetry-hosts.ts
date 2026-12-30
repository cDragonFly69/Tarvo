export const CLAUDE_TELEMETRY_BLOCKED_HOSTS = [
  'statsig.anthropic.com',
  'event-logging.anthropic.com',
  'o1158394.ingest.sentry.io',
  'o1158394.ingest.us.sentry.io',
  'datadoghq.com',
  'datadoghq.eu'
] as const

export function isClaudeTelemetryDomain(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/\.$/, '')
  if (!normalized) {
    return false
  }
  return CLAUDE_TELEMETRY_BLOCKED_HOSTS.some(
    (rule) => normalized === rule || normalized.endsWith(`.${rule}`)
  )
}
