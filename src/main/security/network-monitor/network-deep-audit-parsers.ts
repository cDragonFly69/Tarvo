import { isIP } from 'node:net'
import type {
  NetworkDeepAuditLatencyGap,
  NetworkDeepAuditProxyHeaders,
  NetworkDeepAuditTcpOs,
  NetworkDeepAuditTcpStack
} from '../../../shared/security/network-deep-audit-types'
import { normalizeTwoLetterCountry } from './network-egress-country'

const TCP_OPTION_CODE_MAP: Record<string, number> = {
  eol: 0,
  nop: 1,
  mss: 2,
  wscale: 3,
  ws: 3,
  sackok: 4,
  sok: 4,
  sack: 5,
  timestamp: 8,
  ts: 8
}

export const LOW_MSS_THRESHOLD = 1360
export const HIGH_RELAY_GAP_MS = 220
export const HIGH_CLIENT_RTT_MS = 600
export const PROXY_GAP_SUSPECTED_MS = 80

export type RawTcpSynPayload = {
  ttl?: number
  window?: number
  mss?: number
  window_scale?: number
  options?: string[]
  option_order?: string
}

export type ParsedPeetObserver = {
  ip: string | null
  tcpStack: Omit<NetworkDeepAuditTcpStack, 'osMismatch'>
  latencyGap: NetworkDeepAuditLatencyGap
  proxyHeaders: NetworkDeepAuditProxyHeaders
}

export type ParsedCloudflareTrace = {
  ip: string | null
  countryCode?: string
  colo?: string
  httpVersion?: string
  tlsVersion?: string
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

const asRecord = (val: unknown): Record<string, unknown> | null => (isRecord(val) ? val : null)

const asNonNegInt = (val: unknown): number | null =>
  typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.round(val) : null

function readRawTcpSyn(record: Record<string, unknown> | null): RawTcpSynPayload | null {
  if (!record) {
    return null
  }
  const options = Array.isArray(record.options)
    ? record.options.filter((item): item is string => typeof item === 'string')
    : undefined
  return {
    ttl: typeof record.ttl === 'number' ? record.ttl : undefined,
    window: typeof record.window === 'number' ? record.window : undefined,
    mss: typeof record.mss === 'number' ? record.mss : undefined,
    window_scale: typeof record.window_scale === 'number' ? record.window_scale : undefined,
    options,
    option_order: typeof record.option_order === 'string' ? record.option_order : undefined
  }
}

export function stripPortFromAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  if (isIP(trimmed)) {
    return trimmed
  }
  const bracketed = /^\[([^\]]+)\]:\d+$/.exec(trimmed)
  if (bracketed?.[1] && isIP(bracketed[1])) {
    return bracketed[1]
  }
  const ipv4Port = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(trimmed)
  return ipv4Port?.[1] && isIP(ipv4Port[1]) === 4 ? ipv4Port[1] : null
}

function normalizeTcpOptionList(tcpSyn: RawTcpSynPayload): string[] {
  if (Array.isArray(tcpSyn.options)) {
    return tcpSyn.options
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().toLowerCase())
  }
  if (typeof tcpSyn.option_order === 'string' && tcpSyn.option_order.trim()) {
    return tcpSyn.option_order
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  }
  return []
}

/** Compute standard JA4T fingerprint string: `<window>_<opt-codes>_<mss>_<wscale>`. */
export function computeJa4t(tcpSyn: RawTcpSynPayload | null | undefined): string | null {
  if (!tcpSyn || typeof tcpSyn !== 'object') {
    return null
  }
  const windowSize = asNonNegInt(tcpSyn.window)
  if (windowSize === null) {
    return null
  }
  const optionCodes = normalizeTcpOptionList(tcpSyn)
    .map((name) => TCP_OPTION_CODE_MAP[name])
    .filter((code): code is number => typeof code === 'number')
  const mss = asNonNegInt(tcpSyn.mss)
  const wscale = asNonNegInt(tcpSyn.window_scale)
  return `${windowSize}_${optionCodes.length > 0 ? optionCodes.join('-') : '00'}_${mss !== null && mss > 0 ? String(mss) : '00'}_${wscale !== null ? String(wscale) : '00'}`
}

export function inferInitialTtl(ttl: number | null): number | null {
  return ttl === null || ttl <= 0 || ttl > 255 ? null : ttl <= 64 ? 64 : ttl <= 128 ? 128 : 255
}

export function inferTcpSynOs(tcpSyn: RawTcpSynPayload | null | undefined): NetworkDeepAuditTcpOs {
  if (!tcpSyn || typeof tcpSyn !== 'object') {
    return 'unknown'
  }
  const initialTtl = inferInitialTtl(asNonNegInt(tcpSyn.ttl))
  const optionSig = normalizeTcpOptionList(tcpSyn).join(',')
  const windowSize = asNonNegInt(tcpSyn.window)
  if (initialTtl === 128) {
    return 'windows'
  }
  if (initialTtl === 64) {
    if (
      optionSig.startsWith('mss,nop,wscale,nop,nop,timestamp') ||
      (windowSize === 65535 && optionSig.startsWith('mss,nop,wscale'))
    ) {
      return 'macos'
    }
    if (
      optionSig.includes('sackok,timestamp') ||
      optionSig.includes('sok,ts') ||
      windowSize !== null
    ) {
      return 'linux'
    }
  }
  if (optionSig.startsWith('mss,nop,wscale,nop,nop,timestamp')) {
    return 'macos'
  }
  return optionSig.startsWith('mss,nop,wscale,nop,nop,sackok') ? 'windows' : 'unknown'
}

export function parseProxyHeaders(rawHeaders: unknown): NetworkDeepAuditProxyHeaders {
  const map = new Map<string, string>()
  if (Array.isArray(rawHeaders)) {
    for (const line of rawHeaders) {
      if (typeof line !== 'string') {
        continue
      }
      const sep = line.indexOf(':')
      if (sep <= 0) {
        continue
      }
      const key = line.slice(0, sep).trim().toLowerCase()
      const value = line.slice(sep + 1).trim()
      if (key && value) {
        map.set(key, map.has(key) ? `${map.get(key)}, ${value}` : value)
      }
    }
  } else if (isRecord(rawHeaders)) {
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (typeof v === 'string' && v.trim()) {
        map.set(k.trim().toLowerCase(), v.trim())
      }
    }
  }
  const via = map.get('via') ?? null
  const forwarded = map.get('forwarded') ?? null
  const xForwardedFor = map.get('x-forwarded-for') ?? null
  const otherDetected = ['x-real-ip', 'proxy-connection', 'x-proxy-id', 'client-ip'].filter((key) =>
    map.has(key)
  )
  return {
    available: map.size > 0,
    via,
    forwarded,
    xForwardedFor,
    otherDetected,
    leaked: Boolean(via || forwarded || xForwardedFor || otherDetected.length > 0)
  }
}

export function parsePeetObserverPayload(
  payload: unknown,
  measuredClientRttMs?: number | null
): ParsedPeetObserver | null {
  const record = asRecord(payload)
  if (!record) {
    return null
  }
  const tcpip = asRecord(record.tcpip)
  const tcpSynRecord = asRecord(tcpip?.tcp_syn)
  const tcpSyn = readRawTcpSyn(tcpSynRecord)
  const ipBlock = asRecord(tcpip?.ip)
  const ip =
    stripPortFromAddress(record.ip) ??
    stripPortFromAddress(ipBlock?.src_ip) ??
    stripPortFromAddress(tcpSynRecord?.src_ip)

  const ttl = asNonNegInt(tcpSyn?.ttl ?? ipBlock?.ttl)
  const initialTtl = inferInitialTtl(ttl)
  const hops = ttl !== null && initialTtl !== null && initialTtl >= ttl ? initialTtl - ttl : null
  const mss = asNonNegInt(tcpSyn?.mss)
  const ja4t = computeJa4t(tcpSyn)
  const synOs = inferTcpSynOs(tcpSyn)
  const timing = asRecord(record.timing)
  const observerRttMs = asNonNegInt(timing?.tcp_handshake_rtt_ms ?? timing?.tcp_min_rtt_ms)
  const clientRttMs = asNonNegInt(timing?.tls_rtt_ms) ?? asNonNegInt(measuredClientRttMs)
  const gapMs =
    clientRttMs !== null && observerRttMs !== null ? Math.max(0, clientRttMs - observerRttMs) : null
  const http1 = asRecord(record.http1)
  const http2 = asRecord(record.http2)

  return {
    ip,
    tcpStack: {
      available: Boolean(ttl !== null || mss !== null || ja4t),
      synOs,
      ttl,
      initialTtl,
      hops,
      mss,
      mtu: mss !== null && mss > 0 ? mss + 40 : null,
      windowSize: asNonNegInt(tcpSyn?.window),
      windowScale: asNonNegInt(tcpSyn?.window_scale),
      ja4t,
      p0f: typeof tcpip?.p0f === 'string' && tcpip.p0f.trim() ? tcpip.p0f.trim() : null,
      isWindowsRelay: synOs === 'windows',
      lowMss: mss !== null && mss > 0 && mss < LOW_MSS_THRESHOLD
    },
    latencyGap: {
      available: clientRttMs !== null || observerRttMs !== null,
      clientRttMs,
      observerRttMs,
      gapMs,
      proxySuspected: Boolean(
        timing?.proxy_suspected === true ||
        (gapMs !== null &&
          observerRttMs !== null &&
          gapMs >= PROXY_GAP_SUSPECTED_MS &&
          clientRttMs !== null &&
          clientRttMs > observerRttMs * 1.35)
      ),
      highRelayOverhead: Boolean(
        (gapMs !== null && gapMs >= HIGH_RELAY_GAP_MS) ||
        (clientRttMs !== null && clientRttMs >= HIGH_CLIENT_RTT_MS)
      )
    },
    proxyHeaders: parseProxyHeaders(http1?.headers ?? http2?.sent_frames ?? null)
  }
}

export function parseCloudflareTrace(text: string): ParsedCloudflareTrace | null {
  if (!text || typeof text !== 'string') {
    return null
  }
  const fields = new Map<string, string>()
  for (const rawLine of text.split(/\r?\n/)) {
    const idx = rawLine.indexOf('=')
    if (idx > 0) {
      const key = rawLine.slice(0, idx).trim()
      const val = rawLine.slice(idx + 1).trim()
      if (key && val) {
        fields.set(key, val)
      }
    }
  }
  const ip = stripPortFromAddress(fields.get('ip'))
  const countryCode = normalizeTwoLetterCountry(fields.get('loc'))
  const colo = fields.get('colo')?.toUpperCase()
  const httpVersion = fields.get('http')
  const tlsVersion = fields.get('tls')
  return ip || countryCode || colo
    ? {
        ip,
        ...(countryCode ? { countryCode } : {}),
        ...(colo ? { colo } : {}),
        ...(httpVersion ? { httpVersion } : {}),
        ...(tlsVersion ? { tlsVersion } : {})
      }
    : null
}

export { parseStunMappedIpv4 } from './network-udp-stun-probe'
