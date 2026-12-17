import {
  buildStructuredProxyServerUrl,
  buildStructuredProxyUrls,
  normalizeProxyUrl,
  parseManualProxyInput,
  parseStructuredProxyConfig,
  redactProxyUrl,
  type NetworkProxySettings
} from './network-proxy'

export type ProxyCliInstallUrlFailureCode =
  | 'tooLong'
  | 'invalid'
  | 'unsupportedProtocol'
  | 'missingHost'
  | 'unsafeCharacters'

export const PROXY_CLI_INSTALL_URL_FAILURE_COPY: Record<ProxyCliInstallUrlFailureCode, string> = {
  tooLong: 'Proxy URL is too long.',
  invalid: 'Enter a valid proxy URL.',
  unsupportedProtocol: 'Use an http, https, socks5, or socks5h proxy URL.',
  missingHost: 'Proxy URL must include a host.',
  unsafeCharacters: 'Proxy URL contains unsupported characters.'
}

export type ProxyCliInstallUrlValidation =
  | { ok: true; value: string }
  | { ok: false; code: ProxyCliInstallUrlFailureCode; message: string }

const PROXY_URL_MAX_LENGTH = 2048
const CLI_INSTALL_PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:'])
// Shell/control characters must never reach a proxy URL that is passed to child processes.
const UNSAFE_PROXY_URL_PUNCTUATION = new Set('"\'`|&;<>()$\\{}^!'.split(''))

function hasUnsafeProxyUrlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (
      code <= 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      UNSAFE_PROXY_URL_PUNCTUATION.has(character)
    ) {
      return true
    }
  }
  return false
}

function proxyUrlFailure(code: ProxyCliInstallUrlFailureCode): ProxyCliInstallUrlValidation {
  return { ok: false, code, message: PROXY_CLI_INSTALL_URL_FAILURE_COPY[code] }
}

/** Strict proxy URL validation used by in-app CLI downloads and installer child processes. */
export function validateProxyCliInstallUrl(value: unknown): ProxyCliInstallUrlValidation {
  if (typeof value !== 'string') {
    return { ok: true, value: '' }
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return { ok: true, value: '' }
  }
  if (trimmed.length > PROXY_URL_MAX_LENGTH) {
    return proxyUrlFailure('tooLong')
  }
  if (hasUnsafeProxyUrlCharacters(trimmed)) {
    return proxyUrlFailure('unsafeCharacters')
  }
  const parsed = parseManualProxyInput(trimmed)
  if (!parsed.ok) {
    return proxyUrlFailure(parsed.code)
  }
  let url: URL
  try {
    url = new URL(parsed.value)
  } catch {
    return proxyUrlFailure('invalid')
  }
  if (!CLI_INSTALL_PROXY_PROTOCOLS.has(url.protocol)) {
    return proxyUrlFailure('unsupportedProtocol')
  }
  if (!url.hostname) {
    return proxyUrlFailure('missingHost')
  }
  if (url.port === '0') {
    return proxyUrlFailure('invalid')
  }
  return { ok: true, value: parsed.value }
}

type ProxyCliInstallUrlSettings = Pick<NetworkProxySettings, 'httpProxyUrl' | 'httpProxyConfig'>

/** Validates the effective proxy URLs from structured settings, including http/https overrides. */
export function resolveCliInstallProxyUrl(
  settings: ProxyCliInstallUrlSettings | null | undefined
): ProxyCliInstallUrlValidation {
  const rawConfig = settings?.httpProxyConfig
  if (typeof rawConfig === 'string' && rawConfig.trim()) {
    const structured = parseStructuredProxyConfig(rawConfig)
    if (!structured) {
      return proxyUrlFailure('invalid')
    }
    const urls = buildStructuredProxyUrls(structured)
    for (const candidate of [urls.defaultUrl, urls.httpUrl, urls.httpsUrl]) {
      const validated = validateProxyCliInstallUrl(candidate)
      if (!validated.ok) {
        return validated
      }
    }
    return validateProxyCliInstallUrl(urls.defaultUrl)
  }
  return validateProxyCliInstallUrl(settings?.httpProxyUrl)
}

/** Credential-bearing URL to scrub from errors/logs, preferring the structured profile. */
export function resolveCliInstallProxyRedactionUrl(
  settings: ProxyCliInstallUrlSettings | null | undefined
): string | null {
  const structured = parseStructuredProxyConfig(settings?.httpProxyConfig)
  if (structured) {
    return buildStructuredProxyServerUrl(structured.defaultServer, structured.proxyDnsViaSocks)
  }
  return settings?.httpProxyUrl ?? null
}

export function redactProxyCliInstallUrl(value: string | null | undefined): string | null {
  if (!value) {
    return null
  }
  const normalized = normalizeProxyUrl(value)
  if (normalized.ok && normalized.value) {
    return redactProxyUrl(normalized.value)
  }
  const validated = validateProxyCliInstallUrl(value)
  if (validated.ok && validated.value) {
    return redactProxyUrl(validated.value)
  }
  return '***'
}

const URL_USERINFO_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s?#]*@)/gi

/** Redacts proxy credentials from logs, errors and installer output before they reach UI or logs. */
export function redactProxyCliInstallText(value: unknown, proxyUrl?: string | null): string {
  let text = value instanceof Error ? value.message : String(value)
  text = text.replace(URL_USERINFO_PATTERN, '$1***@')
  if (!proxyUrl) {
    return text
  }
  const normalized = normalizeProxyUrl(proxyUrl)
  if (!normalized.ok || !normalized.value) {
    return text
  }
  text = text.split(normalized.value).join(redactProxyUrl(normalized.value))
  try {
    const parsed = new URL(normalized.value)
    for (const credential of [parsed.password, parsed.username]) {
      if (!credential) {
        continue
      }
      let decoded: string | null = null
      try {
        decoded = decodeURIComponent(credential)
      } catch {
        // Malformed % sequences still get literal credential replacement below.
      }
      const variants = decoded ? [credential, decoded] : [credential]
      for (const secret of new Set(variants)) {
        if (secret.length >= 2) {
          text = text.split(secret).join('***')
        }
      }
    }
  } catch {
    // A normalized URL is always parseable; keep the generic redaction when it is not.
  }
  return text
}
