import {
  buildConfiguredProxyEnv,
  buildStructuredProxyServerUrl,
  normalizeProxyUrl,
  parseManualProxyInput,
  parseStructuredProxyConfig,
  redactProxyUrl,
  type NetworkProxySettings
} from './network-proxy'

/** Agent CLIs that Tavro can download and install in-app through the configured proxy. */
export const PROXY_CLI_INSTALL_AGENTS = [
  'claude',
  'codex',
  'antigravity',
  'opencode',
  'copilot',
  'kimi',
  'cursor',
  'qwen-code',
  'mimo-code',
  'devin',
  'goose',
  'kilo',
  'aug',
  'codebuddy'
] as const

export type ProxyCliInstallAgent = (typeof PROXY_CLI_INSTALL_AGENTS)[number]

export function isProxyCliInstallAgent(value: unknown): value is ProxyCliInstallAgent {
  return (
    typeof value === 'string' && PROXY_CLI_INSTALL_AGENTS.includes(value as ProxyCliInstallAgent)
  )
}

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

function structuredDefaultProxyUrl(settings: ProxyCliInstallUrlSettings | null | undefined) {
  const structured = parseStructuredProxyConfig(settings?.httpProxyConfig)
  return structured
    ? buildStructuredProxyServerUrl(structured.defaultServer, structured.proxyDnsViaSocks)
    : null
}

/** Validates the effective proxy URL from structured settings, falling back to the legacy URL field. */
export function resolveCliInstallProxyUrl(
  settings: ProxyCliInstallUrlSettings | null | undefined
): ProxyCliInstallUrlValidation {
  return validateProxyCliInstallUrl(structuredDefaultProxyUrl(settings) ?? settings?.httpProxyUrl)
}

/** Credential-bearing URL to scrub from errors/logs, preferring the structured profile. */
export function resolveCliInstallProxyRedactionUrl(
  settings: ProxyCliInstallUrlSettings | null | undefined
): string | null {
  return structuredDefaultProxyUrl(settings) ?? settings?.httpProxyUrl ?? null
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
      const decoded = decodeURIComponent(credential)
      for (const secret of new Set([credential, decoded])) {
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

export const CLI_INSTALL_PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'npm_config_proxy',
  'npm_config_https_proxy'
] as const

export type CliInstallProxyEnvironment =
  | {
      ok: true
      env: Record<string, string>
      viaProxy: boolean
      proxyUrl: string | null
      proxyLabel: string | null
    }
  | { ok: false; code: ProxyCliInstallUrlFailureCode; message: string }

function stringifyEnvironment(source: NodeJS.ProcessEnv | Record<string, string | undefined>) {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string') {
      env[key] = value
    }
  }
  return env
}

/** Builds the installer child environment; configured proxy settings override inherited proxy variables. */
export function resolveCliInstallProxyEnvironment(
  settings: NetworkProxySettings | null | undefined,
  baseEnv: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env
): CliInstallProxyEnvironment {
  const validated = resolveCliInstallProxyUrl(settings)
  if (!validated.ok) {
    return { ok: false, code: validated.code, message: validated.message }
  }
  const env = stringifyEnvironment(baseEnv)
  if (!validated.value) {
    return { ok: true, env, viaProxy: false, proxyUrl: null, proxyLabel: null }
  }
  const configured = buildConfiguredProxyEnv({
    ...settings,
    httpProxyUrl: validated.value
  })
  return {
    ok: true,
    env: {
      ...env,
      ...configured,
      npm_config_proxy: configured.HTTP_PROXY ?? validated.value,
      npm_config_https_proxy: configured.HTTPS_PROXY ?? validated.value
    },
    viaProxy: true,
    proxyUrl: validated.value,
    proxyLabel: redactProxyUrl(validated.value)
  }
}

export type ProxyCliInstallPhase =
  | 'preparing'
  | 'downloading'
  | 'installing'
  | 'verifying'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export type ProxyCliInstallErrorCode =
  | 'invalidProxy'
  | 'unsupportedPlatform'
  | 'downloadFailed'
  | 'installFailed'
  | 'verificationFailed'
  | 'timedOut'
  | 'cancelled'
  | 'unknown'

export type ProxyCliInstallOperation = {
  id: string
  phase: ProxyCliInstallPhase
  downloadedBytes: number
  totalBytes: number | null
  percent: number | null
  startedAt: number
  finishedAt?: number
  error?: string
  errorCode?: ProxyCliInstallErrorCode
  installedVersion?: string | null
  viaProxy: boolean
  proxyLabel: string | null
}

export type ProxyCliInstallEntry = {
  agent: ProxyCliInstallAgent
  supported: boolean
  unavailableReason: 'unsupportedPlatform' | null
  installed: boolean
  installedVersion: string | null
  program: string | null
  operation: ProxyCliInstallOperation | null
}

export type ProxyCliInstallSnapshot = {
  revision: number
  entries: ProxyCliInstallEntry[]
}

export type ProxyCliInstallApi = {
  getSnapshot: () => Promise<ProxyCliInstallSnapshot>
  install: (agent: ProxyCliInstallAgent) => Promise<ProxyCliInstallSnapshot>
  cancel: (agent: ProxyCliInstallAgent) => Promise<ProxyCliInstallSnapshot>
  onSnapshotChanged: (callback: (snapshot: ProxyCliInstallSnapshot) => void) => () => void
}

export function isProxyCliInstallSnapshot(value: unknown): value is ProxyCliInstallSnapshot {
  if (value === null || typeof value !== 'object') {
    return false
  }
  const candidate = value as Partial<ProxyCliInstallSnapshot>
  return (
    typeof candidate.revision === 'number' &&
    Array.isArray(candidate.entries) &&
    candidate.entries.every(
      (entry) =>
        entry !== null &&
        typeof entry === 'object' &&
        isProxyCliInstallAgent((entry as Partial<ProxyCliInstallEntry>).agent)
    )
  )
}

/** Executable name for an agent CLI in the in-app download list. */
export function proxyCliInstallCommand(agent: ProxyCliInstallAgent): string {
  switch (agent) {
    case 'antigravity':
      return 'agy'
    case 'cursor':
      return 'cursor-agent'
    case 'aug':
      return 'auggie'
    case 'mimo-code':
      return 'mimo'
    case 'qwen-code':
      return 'qwen'
    default:
      return agent
  }
}
