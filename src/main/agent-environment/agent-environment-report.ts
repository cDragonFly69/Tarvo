import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type {
  AgentEnvironmentAgent,
  AgentEnvironmentCheck,
  AgentEnvironmentReport,
  SystemEnvironmentChange,
  SystemEnvironmentSnapshot,
  SystemPreferenceKey
} from '../../shared/agent-environment/agent-environment-types'
import {
  canonicalEnvironmentTimezone,
  type AgentEnvironmentNetwork
} from './agent-environment-network'

// Some runtimes preserve IANA aliases when resolving a timezone.
const MAINLAND_TIMEZONES = new Set([
  'Asia/Shanghai',
  'Asia/Urumqi',
  'Asia/Chongqing',
  'Asia/Chungking',
  'Asia/Harbin',
  'Asia/Kashgar',
  'PRC'
])

function localeFromSystem(value: string | null): Intl.Locale | null {
  if (!value) {
    return null
  }
  try {
    return new Intl.Locale(value.split('@')[0]!.replaceAll('_', '-'))
  } catch {
    return null
  }
}

function timezoneFromSystem(value: string | null): string | null {
  if (!value) {
    return null
  }
  try {
    return canonicalEnvironmentTimezone(value)
  } catch {
    return null
  }
}

function comparison(
  id: AgentEnvironmentCheck['id'],
  actual: string | null,
  expected: string | undefined
): AgentEnvironmentCheck {
  return {
    id,
    status: !actual || !expected ? 'unavailable' : actual === expected ? 'ok' : 'warning',
    actual,
    expected
  }
}

export function buildAgentEnvironmentReport(
  agent: AgentEnvironmentAgent,
  snapshot: SystemEnvironmentSnapshot,
  network: AgentEnvironmentNetwork,
  checkedAt = Date.now()
): AgentEnvironmentReport {
  const { egress } = network
  const primaryLanguage = snapshot.effectiveLanguages[0] ?? null
  const timezone = timezoneFromSystem(snapshot.preferences.timezone)
  const region = localeFromSystem(snapshot.effectiveLocale)?.region ?? null
  const language = localeFromSystem(primaryLanguage)
  const checks: AgentEnvironmentCheck[] = [
    {
      id: 'egress',
      status: egress && network.sameRoute ? 'ok' : egress ? 'warning' : 'unavailable',
      actual: egress ? `${egress.ip} · ${egress.country}` : null,
      detail: network.sameRoute ? undefined : 'routeUnconfirmed',
      failure: network.egressFailure,
      mainland: egress?.country === 'CN',
      // Anthropic Supported Regions Policy, effective 2026-11-12:
      // https://www.anthropic.com/legal/supported-regions
      // These observed regions are explicitly absent; other providers remain unassessed.
      regionRestricted:
        agent === 'claude' && ['CN', 'HK'].includes(egress?.country ?? '') ? true : undefined
    },
    {
      id: 'location',
      status: snapshot.locationServices === 'unavailable' ? 'unavailable' : 'ok',
      actual: snapshot.locationServices
    },
    {
      ...comparison('timezone', timezone, egress?.timezone),
      mainland: timezone !== null && MAINLAND_TIMEZONES.has(timezone)
    },
    { ...comparison('region', region, egress?.country), mainland: region === 'CN' },
    {
      ...comparison(
        'language',
        language?.language ?? null,
        egress ? new Intl.Locale(egress.locale).language : undefined
      ),
      mainland: language?.region === 'CN'
    },
    {
      id: 'connectivity',
      status:
        network.apiStatus === null
          ? 'unavailable'
          : network.apiStatus === 403 || network.apiStatus === 429 || network.apiStatus >= 500
            ? 'warning'
            : 'ok',
      actual: network.apiStatus === null ? null : `HTTP ${network.apiStatus}`,
      failure: network.apiFailure,
      detail: 'anonymousOnly'
    }
  ]
  const changes: SystemEnvironmentChange[] = []
  if (egress && network.sameRoute && snapshot.configurable) {
    const propose = (key: SystemPreferenceKey, after: string | string[]) => {
      const before = snapshot.preferences[key]
      if (!isDeepStrictEqual(before, after)) {
        changes.push({ key, before, after })
      }
    }
    if (checks.find((check) => check.id === 'timezone')?.status === 'warning') {
      propose('timezone', egress.timezone)
    }
    if (checks.find((check) => check.id === 'region')?.status === 'warning') {
      propose('locale', egress.locale.replaceAll('-', '_'))
    }
    if (checks.find((check) => check.id === 'language')?.status === 'warning') {
      propose('languages', [
        egress.locale,
        ...(snapshot.preferences.languages ?? snapshot.effectiveLanguages).filter(
          (language) => language !== egress.locale
        )
      ])
    }
  }
  return {
    id: randomUUID(),
    agent,
    checkedAt,
    platform: snapshot.platform,
    configurable: snapshot.configurable,
    route: network.route,
    checks,
    changes
  }
}
