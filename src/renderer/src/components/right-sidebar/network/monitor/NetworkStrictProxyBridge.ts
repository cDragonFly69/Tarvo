import type {
  ManagedNetworkState,
  ManagedNetworkStatus
} from '../../../../../../shared/network/managed-network'
import type { ProxyProbeResult } from '../../../../../../shared/network/network-proxy'

export type ManagedNetworkBridge = {
  get: () => Promise<ManagedNetworkStatus>
  save: (state: ManagedNetworkState) => Promise<ManagedNetworkStatus>
  probeProxy: (input?: { candidateUrl?: string }) => Promise<ProxyProbeResult>
}

export type StrictProxyWriteResult =
  | { ok: true; status: ManagedNetworkStatus }
  | { ok: false; reason: 'no-proxy' | 'invalid-url' | 'save-failed'; status?: ManagedNetworkStatus }

export type ClaudeGuardWriteResult =
  | { ok: true; status: ManagedNetworkStatus }
  | { ok: false; status?: ManagedNetworkStatus }

const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/
const BARE_HOST_PORT = /^(?:\[[^\]]+\]|[^/\s:@]+):\d{1,5}$/

export function readManagedNetworkBridge(): ManagedNetworkBridge | undefined {
  return (
    window as {
      api?: { settings?: { managedNetwork?: ManagedNetworkBridge } }
    }
  ).api?.settings?.managedNetwork
}

function isIpv4Address(host: string): boolean {
  if (!IPV4_PATTERN.test(host)) {
    return false
  }
  return host.split('.').every((part) => {
    const value = Number(part)
    return Number.isInteger(value) && value >= 0 && value <= 255
  })
}

function isNumericIpHost(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/g, '')
  if (isIpv4Address(bare)) {
    return true
  }
  return bare.includes(':') && /^[0-9a-f:.]+$/i.test(bare)
}

/** Normalize user or detected proxy endpoints into a strict-mode numeric-IP http(s) origin. */
export function normalizeStrictProxyCandidate(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const withScheme =
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) && BARE_HOST_PORT.test(trimmed)
      ? `http://${trimmed}`
      : trimmed
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    return null
  }
  const lowerHost = parsed.hostname.toLowerCase()
  if (lowerHost === 'localhost') {
    parsed.hostname = '127.0.0.1'
  }
  if (!isNumericIpHost(parsed.hostname)) {
    return null
  }
  if (parsed.port && Number(parsed.port) < 1) {
    return null
  }
  return parsed.origin
}

export async function writeStrictProxyEnabled(
  api: ManagedNetworkBridge,
  enabled: boolean,
  draftUrl?: string
): Promise<StrictProxyWriteResult> {
  let current: ManagedNetworkStatus
  try {
    current = await api.get()
  } catch {
    return { ok: false, reason: 'save-failed' }
  }
  if (!enabled) {
    try {
      const saved = await api.save({
        revision: current.revision,
        settings: {
          ...current.settings,
          strictProxy: false
        }
      })
      return { ok: true, status: saved }
    } catch {
      return { ok: false, reason: 'save-failed', status: current }
    }
  }
  let resolvedUrl =
    normalizeStrictProxyCandidate(draftUrl) ??
    normalizeStrictProxyCandidate(current.settings.proxyUrl) ??
    normalizeStrictProxyCandidate(current.settings.claudeProxy.url)
  if (!resolvedUrl) {
    try {
      const probed = await api.probeProxy()
      resolvedUrl =
        normalizeStrictProxyCandidate(probed.endpoint) ??
        normalizeStrictProxyCandidate(probed.detectedCandidate?.endpoint)
    } catch {
      resolvedUrl = null
    }
  }
  if (!resolvedUrl) {
    return { ok: false, reason: 'no-proxy', status: current }
  }
  const claudeUrl = normalizeStrictProxyCandidate(current.settings.claudeProxy.url) ?? resolvedUrl
  try {
    const saved = await api.save({
      revision: current.revision,
      settings: {
        ...current.settings,
        strictProxy: true,
        proxyUrl: resolvedUrl,
        claudeProxy: {
          mode: 'proxy',
          url: claudeUrl
        }
      }
    })
    return { ok: true, status: saved }
  } catch {
    return { ok: false, reason: 'save-failed', status: current }
  }
}

export async function writeClaudeGuardEnabled(
  api: ManagedNetworkBridge,
  enabled: boolean
): Promise<ClaudeGuardWriteResult> {
  let current: ManagedNetworkStatus
  try {
    current = await api.get()
  } catch {
    return { ok: false }
  }
  try {
    const saved = await api.save({
      revision: current.revision,
      settings: {
        ...current.settings,
        claudeProcessGuard: enabled,
        claudeTelemetryBlock: enabled
      }
    })
    return { ok: true, status: saved }
  } catch {
    return { ok: false, status: current }
  }
}

export async function writeStrictProxyAddress(
  api: ManagedNetworkBridge,
  rawUrl: string
): Promise<StrictProxyWriteResult> {
  const normalized = normalizeStrictProxyCandidate(rawUrl)
  if (!normalized) {
    return { ok: false, reason: 'invalid-url' }
  }
  let current: ManagedNetworkStatus
  try {
    current = await api.get()
  } catch {
    return { ok: false, reason: 'save-failed' }
  }
  try {
    const saved = await api.save({
      revision: current.revision,
      settings: {
        ...current.settings,
        strictProxy: true,
        proxyUrl: normalized,
        claudeProxy: {
          mode: 'proxy',
          url: normalized
        }
      }
    })
    return { ok: true, status: saved }
  } catch {
    return { ok: false, reason: 'save-failed', status: current }
  }
}
