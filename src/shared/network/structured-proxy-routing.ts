import { parseStructuredProxyConfig } from './structured-proxy-storage'
import {
  STRUCTURED_PROXY_OVERRIDE_SCHEMES,
  type StructuredProxyConfig,
  type StructuredProxyOverrideScheme,
  type StructuredProxyServer,
  type StructuredProxyOverride
} from './structured-proxy-types'
import {
  normalizeProxyBypassRules,
  normalizeProxyUrl,
  type NetworkProxySettings
} from './proxy-url-utils'
import { sanitizeNoProxyRules } from './no-proxy-guard'

function encodeProxyCredential(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  )
}

function formatStructuredProxyHost(host: string): string {
  return host.includes(':') ? `[${host}]` : host
}

/** Chromium session.setProxy accepts socks5 but not socks5h; Chromium resolves SOCKS5 DNS remotely. */
export function normalizeElectronProxyRulesUrl(value: string): string {
  return value.replace(/^socks5h:\/\//i, 'socks5://')
}

export function buildStructuredProxyServerUrl(
  server: StructuredProxyServer | StructuredProxyOverride,
  proxyDnsViaSocks = false,
  includeCredentials = true
): string {
  const scheme = server.protocol === 'socks5' && proxyDnsViaSocks ? 'socks5h' : server.protocol
  const username = 'username' in server ? server.username : ''
  const password = 'password' in server ? server.password : ''
  const auth =
    includeCredentials && (username || password)
      ? `${encodeProxyCredential(username)}${password ? `:${encodeProxyCredential(password)}` : ''}@`
      : ''
  return `${scheme}://${auth}${formatStructuredProxyHost(server.host)}:${server.port}`
}

export type StructuredProxyUrls = {
  defaultUrl: string
  httpUrl: string
  httpsUrl: string
  ftpUrl: string
}

export function buildStructuredProxyUrls(config: StructuredProxyConfig): StructuredProxyUrls {
  const defaultUrl = buildStructuredProxyServerUrl(config.defaultServer, config.proxyDnsViaSocks)
  const resolve = (scheme: StructuredProxyOverrideScheme): string => {
    const override = config.overrides?.[scheme]
    return override ? buildStructuredProxyServerUrl(override, config.proxyDnsViaSocks) : defaultUrl
  }
  return {
    defaultUrl,
    httpUrl: resolve('http'),
    httpsUrl: resolve('https'),
    ftpUrl: resolve('ftp')
  }
}

export function hasStructuredProxyOverrides(config: StructuredProxyConfig): boolean {
  return STRUCTURED_PROXY_OVERRIDE_SCHEMES.some((scheme) => Boolean(config.overrides?.[scheme]))
}

/** Chromium proxyRules for a structured config, without credentials (registered separately on challenge). */
export function buildStructuredElectronProxyRules(config: StructuredProxyConfig): string {
  const defaultUrl = normalizeElectronProxyRulesUrl(
    buildStructuredProxyServerUrl(config.defaultServer, config.proxyDnsViaSocks, false)
  )
  if (!hasStructuredProxyOverrides(config)) {
    return defaultUrl
  }
  const ruleFor = (scheme: StructuredProxyOverrideScheme): string => {
    const override = config.overrides?.[scheme]
    return override
      ? normalizeElectronProxyRulesUrl(
          buildStructuredProxyServerUrl(override, config.proxyDnsViaSocks, false)
        )
      : defaultUrl
  }
  return [`http=${ruleFor('http')}`, `https=${ruleFor('https')}`, `ftp=${ruleFor('ftp')}`].join(';')
}

export type ConfiguredProxySnapshot =
  | { status: 'disabled' }
  | { status: 'invalid' }
  | {
      status: 'configured'
      defaultUrl: string
      proxyRules: string
      bypassRules: string
      hasOverrides: boolean
    }

/** Resolves the effective configured proxy for Electron sessions and installer networking. */
export function resolveConfiguredProxySnapshot(
  settings: NetworkProxySettings | null | undefined
): ConfiguredProxySnapshot {
  const bypassRules = normalizeProxyBypassRules(settings?.httpProxyBypassRules)
  const rawConfig = settings?.httpProxyConfig
  if (typeof rawConfig === 'string' && rawConfig.trim()) {
    const structured = parseStructuredProxyConfig(rawConfig)
    if (structured) {
      const urls = buildStructuredProxyUrls(structured)
      const hasOverrides = hasStructuredProxyOverrides(structured)
      return {
        status: 'configured',
        defaultUrl: urls.defaultUrl,
        proxyRules: hasOverrides
          ? buildStructuredElectronProxyRules(structured)
          : normalizeElectronProxyRulesUrl(urls.defaultUrl),
        bypassRules,
        hasOverrides
      }
    }
    return { status: 'invalid' }
  }
  const legacy = normalizeProxyUrl(settings?.httpProxyUrl)
  if (!legacy.ok) {
    return { status: 'invalid' }
  }
  if (!legacy.value) {
    return { status: 'disabled' }
  }
  return {
    status: 'configured',
    defaultUrl: legacy.value,
    proxyRules: normalizeElectronProxyRulesUrl(legacy.value),
    bypassRules,
    hasOverrides: false
  }
}

export function buildConfiguredProxyEnv(
  settings: NetworkProxySettings | null | undefined
): Record<string, string> {
  const structured = parseStructuredProxyConfig(settings?.httpProxyConfig)
  let defaultUrl: string
  let httpUrl: string
  let httpsUrl: string
  if (structured) {
    const urls = buildStructuredProxyUrls(structured)
    defaultUrl = urls.defaultUrl
    httpUrl = urls.httpUrl
    httpsUrl = urls.httpsUrl
  } else {
    const proxy = normalizeProxyUrl(settings?.httpProxyUrl)
    if (!proxy.ok || !proxy.value) {
      return {}
    }
    defaultUrl = proxy.value
    httpUrl = proxy.value
    httpsUrl = proxy.value
  }
  const env: Record<string, string> = {
    HTTP_PROXY: httpUrl,
    HTTPS_PROXY: httpsUrl,
    ALL_PROXY: defaultUrl,
    http_proxy: httpUrl,
    https_proxy: httpsUrl,
    all_proxy: defaultUrl,
    NODE_USE_ENV_PROXY: '1'
  }
  const bypassRules = normalizeProxyBypassRules(settings?.httpProxyBypassRules)
  // Explicit proxy settings must not inherit shell NO_PROXY or bypass protected AI provider domains.
  const noProxy = sanitizeNoProxyRules(bypassRules, { separator: ',' })
  env.NO_PROXY = noProxy
  env.no_proxy = noProxy
  return env
}
