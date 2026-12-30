import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import type {
  NetworkDeepAuditAiPlatformHost,
  NetworkDeepAuditEndpoint
} from '../../../shared/security/network-deep-audit-types'
import { nodeProxyFetch } from '../../network/node-proxy-fetch'
import { loopbackHost, privateLanHost } from '../../network/managed/network-policy'
import { countryNameFromCode } from './network-egress-country'
import {
  parseCloudflareTrace,
  parsePeetObserverPayload,
  stripPortFromAddress,
  type ParsedPeetObserver
} from './network-deep-audit-parsers'

const PROBE_TIMEOUT_MS = 4_800
const IPV6_DIRECT_TIMEOUT_MS = 1_800

const PEET_OBSERVER_URL = 'https://tls.peet.ws/api/all'
const IPV4_ECHO_URL = 'https://api.ipify.org?format=json'
const CLOUDFLARE_TRACE_URL = 'https://cloudflare.com/cdn-cgi/trace'
const IPV6_DIRECT_URL = 'https://api6.ipify.org?format=json'

export const AI_PLATFORM_PROBES: readonly {
  host: NetworkDeepAuditAiPlatformHost
  label: string
  url: string
}[] = [
  { host: 'claude.ai', label: 'claude.ai', url: 'https://claude.ai/cdn-cgi/trace' },
  {
    host: 'api.anthropic.com',
    label: 'api.anthropic.com',
    url: 'https://api.anthropic.com/cdn-cgi/trace'
  },
  { host: 'chatgpt.com', label: 'chatgpt.com', url: 'https://chatgpt.com/cdn-cgi/trace' },
  {
    host: 'api.openai.com',
    label: 'api.openai.com',
    url: 'https://api.openai.com/cdn-cgi/trace'
  }
]

export { parseStunMappedIpv4, probeUdpStunEgress } from './network-udp-stun-probe'

export function collectLocalPublicIpv6Addresses(): string[] {
  const result: string[] = []
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    if (!entries || /^(?:lo|utun|awdl|llw)/i.test(name)) {
      continue
    }
    for (const entry of entries) {
      if (
        entry.family === 'IPv6' &&
        !entry.internal &&
        !loopbackHost(entry.address) &&
        !privateLanHost(entry.address)
      ) {
        result.push(`${name}: ${entry.address}`)
      }
    }
  }
  return result
}

function extractJsonIp(data: unknown): string | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data) || !('ip' in data)) {
    return null
  }
  return stripPortFromAddress(Reflect.get(data, 'ip'))
}

export async function probeDirectIpv6Echo(
  fetchImpl: typeof nodeProxyFetch = nodeProxyFetch,
  timeoutMs = IPV6_DIRECT_TIMEOUT_MS
): Promise<{ reachable: boolean; ip: string | null }> {
  try {
    const res = await fetchImpl(
      IPV6_DIRECT_URL,
      { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } },
      {},
      { family: 6 }
    )
    if (!res.ok) {
      return { reachable: false, ip: null }
    }
    const ip = extractJsonIp(await res.json())
    return ip && isIP(ip) === 6 ? { reachable: true, ip } : { reachable: false, ip: null }
  } catch {
    return { reachable: false, ip: null }
  }
}

export async function probePeetObserver(
  fetchImpl: typeof nodeProxyFetch,
  env: Record<string, string>,
  now: () => number
): Promise<{ parsed: ParsedPeetObserver | null; latencyMs: number; error?: string }> {
  const t0 = now()
  try {
    const response = await fetchImpl(
      PEET_OBSERVER_URL,
      {
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' }
      },
      env,
      { family: 4 }
    )
    const latencyMs = Math.max(0, Math.round(now() - t0))
    if (!response.ok) {
      return { parsed: null, latencyMs, error: `HTTP ${response.status}` }
    }
    return { parsed: parsePeetObserverPayload(await response.json(), latencyMs), latencyMs }
  } catch (error) {
    return {
      parsed: null,
      latencyMs: Math.max(0, Math.round(now() - t0)),
      error: error instanceof Error ? error.message : 'unreachable'
    }
  }
}

export async function probeIpv4Echo(
  fetchImpl: typeof nodeProxyFetch,
  env: Record<string, string>,
  now: () => number
): Promise<NetworkDeepAuditEndpoint> {
  const t0 = now()
  try {
    const response = await fetchImpl(
      IPV4_ECHO_URL,
      { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), headers: { accept: 'application/json' } },
      env,
      { family: 4 }
    )
    const latencyMs = Math.max(0, Math.round(now() - t0))
    if (!response.ok) {
      return {
        id: 'ipv4',
        label: 'IPv4 回显',
        ip: null,
        latencyMs,
        error: `HTTP ${response.status}`
      }
    }
    const ip = extractJsonIp(await response.json())
    return { id: 'ipv4', label: 'IPv4 回显', ip, latencyMs, ...(ip ? {} : { error: 'invalid ip' }) }
  } catch (error) {
    return {
      id: 'ipv4',
      label: 'IPv4 回显',
      ip: null,
      latencyMs: Math.max(0, Math.round(now() - t0)),
      error: error instanceof Error ? error.message : 'unreachable'
    }
  }
}

export async function probeCloudflareEdge(
  fetchImpl: typeof nodeProxyFetch,
  env: Record<string, string>,
  now: () => number
): Promise<NetworkDeepAuditEndpoint & { httpVersion?: string }> {
  const t0 = now()
  try {
    const response = await fetchImpl(
      CLOUDFLARE_TRACE_URL,
      { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), headers: { accept: 'text/plain' } },
      env,
      { family: 4 }
    )
    const latencyMs = Math.max(0, Math.round(now() - t0))
    if (!response.ok) {
      return {
        id: 'cloudflare',
        label: 'Cloudflare 边缘',
        ip: null,
        latencyMs,
        error: `HTTP ${response.status}`
      }
    }
    const parsed = parseCloudflareTrace(await response.text())
    return {
      id: 'cloudflare',
      label: 'Cloudflare 边缘',
      ip: parsed?.ip ?? null,
      ...(parsed?.countryCode
        ? { countryCode: parsed.countryCode, countryName: countryNameFromCode(parsed.countryCode) }
        : {}),
      ...(parsed?.colo ? { colo: parsed.colo } : {}),
      ...(parsed?.httpVersion ? { httpVersion: parsed.httpVersion } : {}),
      latencyMs
    }
  } catch (error) {
    return {
      id: 'cloudflare',
      label: 'Cloudflare 边缘',
      ip: null,
      latencyMs: Math.max(0, Math.round(now() - t0)),
      error: error instanceof Error ? error.message : 'unreachable'
    }
  }
}

export async function probeAiPlatformTrace(
  entry: (typeof AI_PLATFORM_PROBES)[number],
  fetchImpl: typeof nodeProxyFetch,
  env: Record<string, string>,
  now: () => number
) {
  const t0 = now()
  try {
    const response = await fetchImpl(
      entry.url,
      { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), headers: { accept: 'text/plain' } },
      env,
      { family: 4 }
    )
    const latencyMs = Math.max(0, Math.round(now() - t0))
    if (!response.ok) {
      return { host: entry.host, label: entry.label, ip: null, latencyMs, reachable: false }
    }
    const parsed = parseCloudflareTrace(await response.text())
    return {
      host: entry.host,
      label: entry.label,
      ip: parsed?.ip ?? null,
      ...(parsed?.countryCode
        ? { countryCode: parsed.countryCode, countryName: countryNameFromCode(parsed.countryCode) }
        : {}),
      ...(parsed?.colo ? { colo: parsed.colo } : {}),
      latencyMs,
      reachable: Boolean(parsed?.ip)
    }
  } catch {
    return {
      host: entry.host,
      label: entry.label,
      ip: null,
      latencyMs: Math.max(0, Math.round(now() - t0)),
      reachable: false
    }
  }
}
