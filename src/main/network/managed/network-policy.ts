import { isIP } from 'node:net'
import {
  managedNetworkSettingsSchema,
  type ManagedNetworkSettings
} from '../../../shared/network/managed-network'

export function normalizeHost(host: string): string {
  const name = host
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  if (isIP(name) !== 6) {
    return name
  }
  const canonical = new URL(`http://[${name}]/`).hostname.slice(1, -1)
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(canonical)
  if (!mapped) {
    return canonical
  }
  const high = Number.parseInt(mapped[1]!, 16)
  const low = Number.parseInt(mapped[2]!, 16)
  return [high >>> 8, high & 255, low >>> 8, low & 255].join('.')
}

export function loopbackHost(host: string): boolean {
  const name = normalizeHost(host)
  if (name === 'localhost' || name.endsWith('.localhost')) {
    return true
  }
  const family = isIP(name)
  if (family === 4) {
    return name.startsWith('127.')
  }
  if (family !== 6) {
    return false
  }
  return name === '::1'
}

export function unspecifiedHost(host: string): boolean {
  const name = normalizeHost(host)
  return name === '0.0.0.0' || name === '::' || name === '::ffff:0.0.0.0' || name === '::ffff:0:0'
}

export function localListenerHost(host: string): boolean {
  return loopbackHost(host) || unspecifiedHost(host)
}

export function privateLanHost(host: string): boolean {
  const name = normalizeHost(host)
  if (
    name.endsWith('.local') ||
    name.endsWith('.internal') ||
    name.endsWith('.lan') ||
    name.endsWith('.home.arpa')
  ) {
    return true
  }
  const family = isIP(name)
  if (family === 4) {
    const parts = name.split('.').map(Number)
    if (parts.length !== 4) {
      return false
    }
    const [a, b] = parts
    return (
      a === 10 ||
      (a === 100 && b! >= 64 && b! <= 127) ||
      (a === 172 && b! >= 16 && b! <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    )
  }
  if (family === 6) {
    return name.startsWith('fc') || name.startsWith('fd') || name.startsWith('fe80:')
  }
  return Boolean(name && !name.includes('.') && /^[a-z0-9-]+$/.test(name))
}

export function hostMatches(host: string, rules: readonly string[]): boolean {
  const name = normalizeHost(host)
  return rules.some(
    (rule) => name === rule || (!isIP(name) && !isIP(rule) && name.endsWith(`.${rule}`))
  )
}

function normalizeProxy(value: string, requireIp: boolean): string {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('Enter a full HTTP or HTTPS proxy URL.')
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.port && Number(url.port) < 1)
  ) {
    throw new Error('Use an HTTP or HTTPS proxy URL with a valid port and no path or query.')
  }
  if (url.username || url.password) {
    throw new Error('Use a proxy URL without a username or password.')
  }
  if (requireIp && !isIP(normalizeHost(url.hostname))) {
    throw new Error('Strict protection requires a numeric proxy IP address.')
  }
  return url.origin
}

function normalizeBlockedHosts(values: string[]): string[] {
  return [
    ...new Set(
      values.map((raw) => {
        const value = normalizeHost(raw.trim().replace(/^\*?\./, ''))
        if (
          !value ||
          (!isIP(value) && !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value)) ||
          value.includes('..')
        ) {
          throw new Error('Blocked addresses must be domain names or IP addresses.')
        }
        return value
      })
    )
  ]
}

export function validateNetworkSettings(raw: unknown): ManagedNetworkSettings {
  const value = managedNetworkSettingsSchema.parse(raw)
  if (
    value.strictProxy &&
    value.claudeProxy.mode !== 'proxy' &&
    value.claudeProxy.mode !== 'auto'
  ) {
    throw new Error('Strict protection requires an enabled Claude proxy.')
  }
  return {
    strictProxy: value.strictProxy,
    proxyUrl:
      value.proxyUrl.trim() || value.strictProxy
        ? normalizeProxy(value.proxyUrl, value.strictProxy)
        : '',
    blockedHosts: normalizeBlockedHosts(value.blockedHosts),
    claudeProxy: {
      mode: value.claudeProxy.mode,
      url:
        value.claudeProxy.url.trim() || value.claudeProxy.mode === 'proxy'
          ? normalizeProxy(value.claudeProxy.url, value.strictProxy)
          : ''
    },
    claudeProcessGuard: value.claudeProcessGuard,
    claudeTelemetryBlock: value.claudeTelemetryBlock,
    claudeIpLockPolicy: value.claudeIpLockPolicy,
    claudeDnsConsistencyGuard: value.claudeDnsConsistencyGuard
  }
}

export function safeNetworkError(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) {
    return `Connection failed (${code}).`
  }
  // Transport errors may carry credentials or a full URL.
  return 'Connection failed. Check the upstream proxy and retry.'
}

export function validateNetworkTarget(host: string, port: number): void {
  if (
    !host ||
    host.length > 253 ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    /[\s\\/@?#]/.test(host)
  ) {
    throw new Error('Invalid connection target.')
  }
}
