import type {
  ClaudeEgressAlertDetail,
  ClaudeIpLockPolicy,
  ClaudeProxyBlockReason
} from '../../../shared/network/managed-network'
import { normalizeTwoLetterCountry } from '../../security/network-monitor/network-egress-country'
import { classifyExitKind } from '../../security/network-monitor/network-egress-grade'
import { defaultFetchExitSignals } from '../../security/network-monitor/network-egress-probe'
import { nodeProxyFetch, type NodeProxyFetchOptions } from '../node-proxy-fetch'
import { connectNetworkTarget } from './network-transport'
import type { LocalProxyCandidate } from '../../security/shield/shield-auto-detect'

const CLAUDE_DOH_TRACE_URL = 'https://cloudflare-dns.com/cdn-cgi/trace'
const CLAUDE_DOH_TRACE_TIMEOUT_MS = 3_500

async function fetchDohCountryTrace(
  timeoutMs: number,
  tunnel: NodeProxyFetchOptions['tunnel']
): Promise<{ countryCode: string | null } | null> {
  try {
    const response = await nodeProxyFetch(
      CLAUDE_DOH_TRACE_URL,
      {
        signal: AbortSignal.timeout(timeoutMs)
      },
      {},
      { tunnel }
    )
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
  exitKind?: 'native-residential' | 'dual-isp' | 'datacenter' | 'unknown' | null
  serverTimeMs?: number | null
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
  claudeDatacenterIpBlock?: boolean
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
        | 'frequent-ip-change'
        | 'country-jump'
        | 'ip-change'
        | 'dns-mismatch'
        | 'restricted-region'
        | 'datacenter-ip'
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

export function normalizeEgressProbe(
  raw: ClaudeEgressProbeResult | null
): ClaudeEgressProbeResult | null {
  if (!raw) {
    return null
  }
  const normalized: ClaudeEgressProbeResult = {
    ip: normalizeEgressIp(raw.ip),
    country: normalizeEgressCountry(raw.country),
    ...(raw.registeredCountry !== undefined
      ? { registeredCountry: normalizeEgressCountry(raw.registeredCountry) }
      : {}),
    ...(raw.dnsCountry !== undefined ? { dnsCountry: normalizeEgressCountry(raw.dnsCountry) } : {}),
    ...(raw.exitKind !== undefined ? { exitKind: raw.exitKind } : {}),
    ...(raw.serverTimeMs !== undefined ? { serverTimeMs: raw.serverTimeMs } : {})
  }
  return normalized.ip || normalized.country || normalized.dnsCountry || normalized.exitKind
    ? normalized
    : null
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
  upstreamProxy?: string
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
  const tunnel = (host: string, port: number, signal: AbortSignal) =>
    connectNetworkTarget(host, port, proxyUrl, signal, { upstreamProxy: deps.upstreamProxy })
  const fetchExitSignals = deps.fetchExitSignals ?? defaultFetchExitSignals
  const fetchDohTrace =
    deps.fetchDohTrace ?? (() => fetchDohCountryTrace(CLAUDE_DOH_TRACE_TIMEOUT_MS, tunnel))
  try {
    const [signals, dohTrace] = await Promise.all([
      fetchExitSignals([candidate], { strictProxy: true, tunnel }),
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
    const exitKind = classifyExitKind(signals)
    const serverTimeMs =
      typeof signals.serverTimeMs === 'number' && Number.isFinite(signals.serverTimeMs)
        ? signals.serverTimeMs
        : undefined
    return {
      ip,
      country,
      dnsCountry,
      ...(registeredCountry ? { registeredCountry } : {}),
      ...(exitKind !== 'unknown' ? { exitKind } : {}),
      ...(serverTimeMs !== undefined ? { serverTimeMs } : {})
    }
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
        'country-jump' | 'ip-change' | 'dns-mismatch' | 'restricted-region' | 'datacenter-ip'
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
    exitKind: probe.exitKind ?? null,
    baselineAt: baseline?.recordedAt ?? null
  }

  if (policy.claudeDatacenterIpBlock && probe.exitKind === 'datacenter') {
    return { allowed: false, reason: 'datacenter-ip', detail }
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
