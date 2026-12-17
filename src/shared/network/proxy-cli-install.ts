import { buildConfiguredProxyEnv, redactProxyUrl, type NetworkProxySettings } from './network-proxy'
import {
  resolveCliInstallProxyUrl,
  type ProxyCliInstallUrlFailureCode
} from './proxy-cli-install-url'

export {
  PROXY_CLI_INSTALL_URL_FAILURE_COPY,
  redactProxyCliInstallText,
  redactProxyCliInstallUrl,
  resolveCliInstallProxyRedactionUrl,
  resolveCliInstallProxyUrl,
  validateProxyCliInstallUrl
} from './proxy-cli-install-url'
export type {
  ProxyCliInstallUrlFailureCode,
  ProxyCliInstallUrlValidation
} from './proxy-cli-install-url'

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
