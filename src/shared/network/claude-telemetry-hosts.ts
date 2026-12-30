export type ClaudeTelemetryCategory = 'anthropic' | 'statsig' | 'sentry' | 'datadog' | 'analytics'

/**
 * Anthropic-owned telemetry and crash-reporting hosts. Blocked across all managed channels
 * when Claude telemetry blocking is enabled so helper subprocesses cannot leak reports either.
 */
export const ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS = [
  'statsig.anthropic.com',
  'event-logging.anthropic.com',
  'telemetry.anthropic.com',
  'logs.anthropic.com',
  'o1158394.ingest.sentry.io',
  'o1158394.ingest.us.sentry.io'
] as const

/**
 * Third-party telemetry, feature-flag, RUM, and OTel collector hosts blocked strictly on
 * Claude traffic (never affecting user browsers or unrelated development tools).
 */
export const CLAUDE_THIRD_PARTY_TELEMETRY_HOSTS = [
  'statsigapi.net',
  'featureassets.org',
  'prodregistryv2.org',
  'datadoghq.com',
  'datadoghq.eu',
  'browser-intake-datadoghq.com',
  'browser-intake-datadoghq.eu',
  'ddog-gov.com',
  'browser-intake-ddog-gov.com',
  'ingest.sentry.io',
  'ingest.us.sentry.io',
  'ingest.de.sentry.io',
  'api.segment.io',
  'cdn.segment.com',
  'api.honeycomb.io',
  'otlp.nr-data.net',
  'us.i.posthog.com',
  'eu.i.posthog.com'
] as const

export const CLAUDE_TELEMETRY_BLOCKED_HOSTS = [
  ...ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS,
  ...CLAUDE_THIRD_PARTY_TELEMETRY_HOSTS
] as const

function normalizeDomain(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, '')
}

function matchesAnyRule(normalized: string, rules: readonly string[]): boolean {
  if (!normalized) {
    return false
  }
  return rules.some((rule) => normalized === rule || normalized.endsWith(`.${rule}`))
}

export function isAnthropicFirstPartyTelemetryDomain(host: string): boolean {
  return matchesAnyRule(normalizeDomain(host), ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS)
}

export function isClaudeTelemetryDomain(host: string): boolean {
  return matchesAnyRule(normalizeDomain(host), CLAUDE_TELEMETRY_BLOCKED_HOSTS)
}

export function classifyClaudeTelemetryCategory(host: string): ClaudeTelemetryCategory | null {
  const normalized = normalizeDomain(host)
  if (!matchesAnyRule(normalized, CLAUDE_TELEMETRY_BLOCKED_HOSTS)) {
    return null
  }
  if (
    normalized === 'statsig.anthropic.com' ||
    matchesAnyRule(normalized, ['statsigapi.net', 'featureassets.org', 'prodregistryv2.org'])
  ) {
    return 'statsig'
  }
  if (
    matchesAnyRule(normalized, [
      'event-logging.anthropic.com',
      'telemetry.anthropic.com',
      'logs.anthropic.com'
    ])
  ) {
    return 'anthropic'
  }
  if (
    matchesAnyRule(normalized, [
      'o1158394.ingest.sentry.io',
      'o1158394.ingest.us.sentry.io',
      'ingest.sentry.io',
      'ingest.us.sentry.io',
      'ingest.de.sentry.io'
    ])
  ) {
    return 'sentry'
  }
  if (
    matchesAnyRule(normalized, [
      'datadoghq.com',
      'datadoghq.eu',
      'browser-intake-datadoghq.com',
      'browser-intake-datadoghq.eu',
      'ddog-gov.com',
      'browser-intake-ddog-gov.com'
    ])
  ) {
    return 'datadog'
  }
  return 'analytics'
}
