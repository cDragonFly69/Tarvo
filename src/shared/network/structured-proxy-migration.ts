import { normalizeStructuredProxyHost, parseStructuredProxyPort } from './structured-proxy-config'
import { parseStructuredProxyConfig } from './structured-proxy-storage'
import {
  STRUCTURED_PROXY_OVERRIDE_SCHEMES,
  type StructuredProxyConfig,
  type StructuredProxyProtocol,
  type StructuredProxyServer
} from './structured-proxy-types'
import { parseManualProxyInput, type NetworkProxySettings } from './proxy-url-utils'

const STRUCTURED_DEFAULT_PORTS: Record<string, number> = {
  'http:': 80,
  'https:': 443,
  'socks:': 1080,
  'socks4:': 1080,
  'socks5:': 1080,
  'socks5h:': 1080
}

function decodeProxyCredential(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function migrateLegacyProxyConfig(value: unknown): StructuredProxyConfig | null {
  const parsed = parseManualProxyInput(value)
  if (!parsed.ok || !parsed.value) {
    return null
  }
  let url: URL
  try {
    url = new URL(parsed.value)
  } catch {
    return null
  }
  let protocol: StructuredProxyProtocol
  switch (url.protocol) {
    case 'http:':
      protocol = 'http'
      break
    case 'https:':
      protocol = 'https'
      break
    case 'socks4:':
      protocol = 'socks4'
      break
    case 'socks:':
    case 'socks5:':
    case 'socks5h:':
      protocol = 'socks5'
      break
    default:
      return null
  }
  const host = normalizeStructuredProxyHost(url.hostname)
  if (!host.ok) {
    return null
  }
  const rawPort = url.port ? Number(url.port) : STRUCTURED_DEFAULT_PORTS[url.protocol]
  const port = parseStructuredProxyPort(rawPort)
  if (!port.ok) {
    return null
  }
  return {
    version: 1,
    defaultServer: {
      protocol,
      host: host.value,
      port: port.value,
      username: decodeProxyCredential(url.username),
      password: decodeProxyCredential(url.password)
    },
    overrides: {},
    proxyDnsViaSocks: url.protocol === 'socks5h:'
  }
}

/** Reads the structured config, falling back to parsing the legacy single proxy URL. */
export function resolveStructuredProxyConfig(
  settings: Pick<NetworkProxySettings, 'httpProxyConfig' | 'httpProxyUrl'> | null | undefined
): StructuredProxyConfig | null {
  const structured = parseStructuredProxyConfig(settings?.httpProxyConfig)
  if (structured) {
    return structured
  }
  return migrateLegacyProxyConfig(settings?.httpProxyUrl)
}

export function redactStructuredProxyConfig(config: StructuredProxyConfig): StructuredProxyConfig {
  const redactServer = <T extends StructuredProxyServer>(server: T): T => ({
    ...server,
    username: server.username ? '***' : '',
    password: server.password ? '***' : ''
  })
  const overrides: StructuredProxyConfig['overrides'] = {}
  for (const scheme of STRUCTURED_PROXY_OVERRIDE_SCHEMES) {
    const override = config.overrides?.[scheme]
    if (override) {
      overrides[scheme] = { ...override }
    }
  }
  return {
    ...config,
    defaultServer: redactServer(config.defaultServer),
    overrides
  }
}
