import type { ManagedNetworkSettings } from '../../../shared/network/managed-network'
import { loopbackHost, normalizeHost } from '../../network/managed/network-policy'
import type { ShieldProxyProtocol } from './shield-types'

export type ParsedLoopbackProxy = {
  protocol: ShieldProxyProtocol
  host: string
  port: number
  url: string
}

function mapLoopbackProtocol(protocol: string): ShieldProxyProtocol | null {
  if (protocol === 'http:') {
    return 'http'
  }
  if (protocol === 'https:') {
    return 'https'
  }
  if (protocol === 'socks5:' || protocol === 'socks5h:' || protocol === 'socks:') {
    return 'socks5'
  }
  return null
}

export function parseLoopbackProxyUrl(
  rawUrl: string | null | undefined
): ParsedLoopbackProxy | null {
  const trimmed = rawUrl?.trim()
  if (!trimmed) {
    return null
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  const protocol = mapLoopbackProtocol(parsed.protocol)
  if (!protocol) {
    return null
  }
  const host = normalizeHost(parsed.hostname)
  if (!host || !loopbackHost(host)) {
    return null
  }
  const port = parsed.port
    ? Number.parseInt(parsed.port, 10)
    : protocol === 'https'
      ? 443
      : protocol === 'http'
        ? 80
        : Number.NaN
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null
  }
  return { protocol, host, port, url: parsed.href }
}

export function resolveManagedNetworkLoopbackProxy(
  settings: Pick<ManagedNetworkSettings, 'proxyUrl' | 'claudeProxy'> | null | undefined
): ParsedLoopbackProxy | null {
  if (!settings) {
    return null
  }
  const primary = parseLoopbackProxyUrl(settings.proxyUrl)
  if (primary) {
    return primary
  }
  if (settings.claudeProxy?.mode === 'proxy') {
    return parseLoopbackProxyUrl(settings.claudeProxy.url)
  }
  return null
}
