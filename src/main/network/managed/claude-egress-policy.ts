import type {
  ClaudeEgressAlertDetail,
  ClaudeIpLockPolicy,
  ClaudeProxyBlockReason
} from '../../../shared/network/managed-network'
import { normalizeTwoLetterCountry } from '../../security/network-monitor/network-egress-country'
import { defaultFetchExitSignals } from '../../security/network-monitor/network-egress-probe'
import type { LocalProxyCandidate } from '../../security/shield/shield-auto-detect'

const CLAUDE_DOH_TRACE_URL = 'https://cloudflare-dns.com/cdn-cgi/trace'
const CLAUDE_DOH_TRACE_TIMEOUT_MS = 3_500

async function fetchDohCountryTrace(
  timeoutMs: number
): Promise<{ countryCode: string | null } | null> {
  try {
    const response = await fetch(CLAUDE_DOH_TRACE_URL, {
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!response.ok) {
      return null
    }
    const text = await response.text()
    const match = /^loc=([A-Za-z]{2})$/m.exec(text)
    return match?.[1] ? { countryCode: match[1].toUpperCase() } : null
  } catch {
    return null
  }
}

export const RESTRICTED_CLAUDE_REGION_CODES: ReadonlySet<string> = new Set([
  'CN',
  'HK',
  'MO',
  'RU',
  'IR',
  'KP',
  'BY',
  'SY',
  'CU'
])

export type ClaudeEgressProbeResult = {
  ip: string | null
  country: string | null
  registeredCountry?: string | null
  dnsCountry?: string | null
}

export type ClaudeEgressBaseline = {
  ip: string | null
  country: string | null
  proxyUrl: string
  recordedAt: number
}

export type ClaudeEgressCheckPolicy = {
  claudeIpLockPolicy: ClaudeIpLockPolicy
  claudeDnsConsistencyGuard: boolean
}

export type ClaudeEgressDecision =
  | {
      allowed: true
      probe: ClaudeEgressProbeResult | null
      baseline: ClaudeEgressBaseline | null
    }
  | {
      allowed: false
      reason: Extract<
        ClaudeProxyBlockReason,
        'country-jump' | 'ip-change' | 'dns-mismatch' | 'restricted-region'
      >
      detail: ClaudeEgressAlertDetail
      probe: ClaudeEgressProbeResult
    }

export function normalizeEgressIp(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function normalizeEgressCountry(value: string | null | undefined): string | null {
  return normalizeTwoLetterCountry(value ?? undefined) ?? null
}

export function isRestrictedClaudeRegion(countryCode: string | null | undefined): boolean {
  const normalized = normalizeEgressCountry(countryCode)
  return Boolean(normalized && RESTRICTED_CLAUDE_REGION_CODES.has(normalized))
}

function proxyUrlToCandidate(proxyUrl: string): LocalProxyCandidate | null {
  try {
    const parsed = new URL(proxyUrl)
    const protocol =
      parsed.protocol === 'https:'
        ? 'https'
        : parsed.protocol.startsWith('socks')
          ? 'socks5'
          : 'http'
    const defaultPort = protocol === 'https' ? 443 : protocol === 'socks5' ? 1080 : 80
    const port = Number(parsed.port || defaultPort)
    if (!parsed.hostname || !Number.isInteger(port) || port < 1 || port > 65535) {
      return null
    }
    return {
      host: parsed.hostname.replace(/^\[|\]$/g, ''),
      port,
      protocol,
      source: 'env'
    }
  } catch {
    return null
  }
}

export type DefaultClaudeEgressProbeDeps = {
  fetchExitSignals?: typeof defaultFetchExitSignals
  fetchDohTrace?: () => Promise<{ countryCode?: string | null } | null>
}

export async function probeClaudeEgressWithDeps(
  proxyUrl: string,
  deps: DefaultClaudeEgressProbeDeps = {}
): Promise<ClaudeEgressProbeResult | null> {
  const candidate = proxyUrlToCandidate(proxyUrl)
  if (!candidate) {
    return null
  }
  const fetchExitSignals = deps.fetchExitSignals ?? defaultFetchExitSignals
  const fetchDohTrace =
    deps.fetchDohTrace ?? (() => fetchDohCountryTrace(CLAUDE_DOH_TRACE_TIMEOUT_MS))
  try {
    const [signals, dohTrace] = await Promise.all([
      fetchExitSignals([candidate], { strictProxy: true }),
      fetchDohTrace().catch(() => null)
    ])
    const ip = normalizeEgressIp(signals?.ip)
    const country = normalizeEgressCountry(signals?.countryCode)
    const dnsCountry = normalizeEgressCountry(dohTrace?.countryCode)
    if (!signals || (!ip && !country)) {
      return isRestrictedClaudeRegion(dnsCountry) ? { ip, country, dnsCountry } : null
    }
    const registeredCountry = [
      signals.registeredCountryCode,
      'registryCountryCode' in signals ? signals.registryCountryCode : undefined,
      'broadcastCountryCode' in signals ? signals.broadcastCountryCode : undefined
    ]
      .map((value) => (typeof value === 'string' ? normalizeEgressCountry(value) : null))
      .find((code) => code && code !== country && !isRestrictedClaudeRegion(code))
    return { ip, country, dnsCountry, ...(registeredCountry ? { registeredCountry } : {}) }
  } catch {
    return null
  }
}

export async function defaultProbeClaudeEgress(
  proxyUrl: string
): Promise<ClaudeEgressProbeResult | null> {
  return probeClaudeEgressWithDeps(proxyUrl)
}

export function evaluateClaudeEgressPolicy(input: {
  probe: ClaudeEgressProbeResult
  baseline: ClaudeEgressBaseline | null
  policy: ClaudeEgressCheckPolicy
}):
  | { allowed: true }
  | {
      allowed: false
      reason: Extract<
        ClaudeProxyBlockReason,
        'country-jump' | 'ip-change' | 'dns-mismatch' | 'restricted-region'
      >
      detail: ClaudeEgressAlertDetail
    } {
  const { probe, baseline, policy } = input
  const detail: ClaudeEgressAlertDetail = {
    previousIp: baseline?.ip ?? null,
    currentIp: probe.ip,
    previousCountry: baseline?.country ?? null,
    currentCountry: probe.country,
    dnsCountry: probe.dnsCountry ?? null,
    baselineAt: baseline?.recordedAt ?? null
  }

  if (policy.claudeDnsConsistencyGuard) {
    if (isRestrictedClaudeRegion(probe.country)) {
      return { allowed: false, reason: 'restricted-region', detail }
    }
    const dnsCountry = normalizeEgressCountry(probe.dnsCountry)
    const validCountries = new Set(
      [probe.country, probe.registeredCountry]
        .map(normalizeEgressCountry)
        .filter((code): code is string => Boolean(code) && !isRestrictedClaudeRegion(code))
    )
    if (
      isRestrictedClaudeRegion(dnsCountry) ||
      (dnsCountry && validCountries.size > 0 && !validCountries.has(dnsCountry))
    ) {
      return { allowed: false, reason: 'dns-mismatch', detail }
    }
  }

  if (policy.claudeIpLockPolicy !== 'off' && baseline) {
    const sameIp = Boolean(baseline.ip && probe.ip && baseline.ip === probe.ip)
    if (!sameIp && baseline.country && probe.country && baseline.country !== probe.country) {
      return { allowed: false, reason: 'country-jump', detail }
    }
    if (policy.claudeIpLockPolicy === 'strict-ip' && baseline.ip && probe.ip && !sameIp) {
      return { allowed: false, reason: 'ip-change', detail }
    }
  }

  return { allowed: true }
}
