import { TAVRO_DSH_CC_SWITCH_API_KEY_ENV } from '../../cc-switch/cc-switch-dsh-api-key-env'
import {
  DEFAULT_CLAUDE_GUARD_LANGUAGE,
  DEFAULT_CLAUDE_GUARD_LOCALE,
  DEFAULT_CLAUDE_GUARD_TIMEZONE,
  isChinaRegionTimezone,
  isOfficialClaudeLaunchEnv,
  readCachedNetworkMonitorEgress,
  resolveTimezoneFromEgress
} from '../../network/managed/claude-process-guard'
import type { ShieldLaunch, ShieldProvider } from './shield-types'

const SAFE_SYSTEM_ENV_KEYS = new Set([
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'PATH',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'COLORTERM',
  'TMPDIR',
  'TMP',
  'TEMP',
  'PWD',
  'ZDOTDIR',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
  'XDG_RUNTIME_DIR',
  // Developer toolchain roots required by git/node/pnpm/python/rust CLIs
  'CARGO_HOME',
  'RUSTUP_HOME',
  'PNPM_HOME',
  'VIRTUAL_ENV',
  'PYENV_ROOT',
  'NVM_DIR',
  'FNM_DIR',
  'VOLTA_HOME',
  'UV_CACHE_DIR',
  // Desktop display session variables required by local GUI/computer-use MCP servers
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XAUTHORITY',
  // Tavro child-session sealing & entrypoint markers
  'TAVRO_SESSION_ID',
  'TAVRO_SPAWN_TOKEN',
  'TAVRO_CLAUDE_CHAT_ENTRYPOINT'
])

const PRIVACY_LEAKING_LOCALE_ENV_KEYS = [
  '__CF_USER_TEXT_ENCODING',
  'CF_USER_TEXT_ENCODING',
  'Apple_PubSub_Socket_Render',
  'LC_TIME',
  'LC_NUMERIC',
  'LC_MONETARY',
  'LC_MESSAGES',
  'LC_COLLATE',
  'LC_PAPER',
  'LC_NAME',
  'LC_ADDRESS',
  'LC_TELEPHONE',
  'LC_MEASUREMENT',
  'LC_IDENTIFICATION'
] as const

export const PROVIDER_ALLOWED_ENV_KEYS: Record<ShieldProvider, readonly string[]> = {
  claude: [
    'CLAUDE_CONFIG_DIR',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_BASE_URL',
    'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
    'DISABLE_TELEMETRY',
    'DISABLE_ERROR_REPORTING',
    'DO_NOT_TRACK'
  ],
  codex: ['CODEX_HOME', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'SKY_CUA_SERVICE_PATH'],
  antigravity: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTIGRAVITY_HOME'],
  dsh: ['DEEPSEEK_API_KEY', 'DEEPSEEK_BASE_URL', 'DSH_HOME', TAVRO_DSH_CC_SWITCH_API_KEY_ENV],
  grok: ['GROK_HOME', 'XAI_API_KEY', 'GROK_API_KEY', 'XAI_BASE_URL', 'GROK_BASE_URL'],
  acp: []
}

const VALID_TIMEZONE_RE = /^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/

export function normalizeShieldTimezone(timezone?: string): string | undefined {
  const trimmed = timezone?.trim()
  if (!trimmed || !VALID_TIMEZONE_RE.test(trimmed)) {
    return undefined
  }
  return trimmed
}

export function resolveCachedShieldTimezone(params: {
  agent: string
  trustedTimezone?: string
  nodeTimezone?: string
  healthTimezone?: string
}): string | undefined {
  const accept = (timezone?: string): string | undefined => {
    const normalized = normalizeShieldTimezone(timezone)
    if (!normalized) {
      return undefined
    }
    if (params.agent === 'claude' && isChinaRegionTimezone(normalized)) {
      return undefined
    }
    return normalized
  }
  return (
    accept(params.trustedTimezone) ??
    accept(params.nodeTimezone) ??
    accept(params.healthTimezone) ??
    accept(resolveTimezoneFromEgress(readCachedNetworkMonitorEgress())) ??
    (params.agent === 'claude' ? DEFAULT_CLAUDE_GUARD_TIMEZONE : undefined)
  )
}

export function scrubShieldEnvironment(
  env: NodeJS.ProcessEnv,
  launch: Pick<ShieldLaunch, 'endpoint' | 'provider' | 'timezone' | 'extraAllowedEnvKeys'> & {
    scrubEnvironment?: boolean
  }
): Record<string, string> {
  const scrub = launch.scrubEnvironment !== false
  const allowed = new Set<string>([
    ...SAFE_SYSTEM_ENV_KEYS,
    ...(launch.provider ? PROVIDER_ALLOWED_ENV_KEYS[launch.provider] : []),
    ...(launch.extraAllowedEnvKeys ?? [])
  ])

  const clean: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    const dshSwitchKey = launch.provider === 'dsh' && /^CC_SWITCH_DSH_[A-Z0-9_]+$/.test(key)
    if (value !== undefined && (!scrub || allowed.has(key) || dshSwitchKey)) {
      clean[key] = value
    }
  }

  const applyClaudePrivacyGuard =
    launch.provider === 'claude' && (scrub || isOfficialClaudeLaunchEnv(env))

  if (scrub || applyClaudePrivacyGuard) {
    for (const key of PRIVACY_LEAKING_LOCALE_ENV_KEYS) {
      delete clean[key]
    }
    clean.LANG = DEFAULT_CLAUDE_GUARD_LOCALE
    clean.LC_ALL = DEFAULT_CLAUDE_GUARD_LOCALE
    clean.LC_CTYPE = DEFAULT_CLAUDE_GUARD_LOCALE
    clean.LANGUAGE = DEFAULT_CLAUDE_GUARD_LANGUAGE
  }

  const explicitTz = normalizeShieldTimezone(launch.timezone)
  if (explicitTz) {
    if (scrub || launch.provider !== 'claude' || applyClaudePrivacyGuard) {
      clean.TZ = explicitTz
    }
  } else if (applyClaudePrivacyGuard) {
    const inheritedTz = normalizeShieldTimezone(env.TZ)
    clean.TZ =
      inheritedTz && !isChinaRegionTimezone(inheritedTz)
        ? inheritedTz
        : DEFAULT_CLAUDE_GUARD_TIMEZONE
  }

  if (launch.endpoint) {
    Object.assign(clean, {
      HTTP_PROXY: launch.endpoint,
      HTTPS_PROXY: launch.endpoint,
      ALL_PROXY: launch.endpoint,
      http_proxy: launch.endpoint,
      https_proxy: launch.endpoint,
      all_proxy: launch.endpoint
    })
  }
  clean.NO_PROXY = clean.no_proxy = '127.0.0.1,localhost,::1'
  return clean
}
