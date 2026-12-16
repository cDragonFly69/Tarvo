import { normalizeProxyUrl } from '../../shared/network/network-proxy'
import { STARTUP_UPDATE_PROMPT_SUPPRESSION_ENV } from '../../shared/agent-launch/startup/agent-startup-update-prompt'
import { isNetworkProxyEnvKey, managedProxyEnvironment } from '../network/managed/proxy-environment'
import type { CaptureUpstreamPolicy } from '../network/managed/capture-route'

const CLAUDE_CODE_PROXY_KEYS = [
  'CLAUDE_CODE_HTTPS_PROXY',
  'CLAUDE_CODE_HTTP_PROXY',
  'CLAUDE_CODE_ALL_PROXY',
  'CLAUDE_CODE_NO_PROXY'
] as const
const claudeCodeProxyKeys = new Set<string>(CLAUDE_CODE_PROXY_KEYS)

export function isClaudeCodeProxyEnvKey(key: string): boolean {
  return claudeCodeProxyKeys.has(key.toUpperCase())
}

function isProxyUrlEnvKey(key: string): boolean {
  const normalized = key.toUpperCase()
  if (normalized === 'NO_PROXY' || normalized === 'CLAUDE_CODE_NO_PROXY') {
    return false
  }
  return isNetworkProxyEnvKey(key) || claudeCodeProxyKeys.has(normalized)
}

// Launch-time switches keep update screens quiet, but an explicit update must be allowed to run.
const UPDATE_DISABLING_KEYS = new Set(
  [
    ...Object.values(STARTUP_UPDATE_PROMPT_SUPPRESSION_ENV).flatMap((env) => Object.keys(env)),
    'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
    'CLAUDE_CODE_DISABLE_AUTO_UPDATE',
    'DISABLE_UPDATES',
    'DISABLE_UPGRADE_COMMAND'
  ].map((key) => key.toUpperCase())
)

// Relay/provider routing and credentials belong to chat traffic, not to the CLI's own updater.
const RELAY_ENV_KEYS = new Set([
  'AWS_BEARER_TOKEN_BEDROCK',
  'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR',
  'CLAUDE_CODE_EFFORT_LEVEL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_VERTEX',
  'OPENAI_API_BASE',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'TAVRO_CC_SWITCH_API_KEY'
])

function isNeutralizedKey(key: string): boolean {
  const normalized = key.toUpperCase()
  return (
    UPDATE_DISABLING_KEYS.has(normalized) ||
    RELAY_ENV_KEYS.has(normalized) ||
    normalized.startsWith('ANTHROPIC_')
  )
}

/** Keeps proxy and host variables, drops third-party relay and update-disable switches. */
export function sanitizeAgentCliUpdaterEnvironment(
  env: Readonly<Record<string, string>>,
  managedProxyEndpoint?: string
): Record<string, string> {
  const sanitized = Object.fromEntries(
    Object.entries(env).filter(([key]) => !isNeutralizedKey(key))
  )
  if (!managedProxyEndpoint) {
    return sanitized
  }
  const withoutClaudeProxy = Object.fromEntries(
    Object.entries(sanitized).filter(([key]) => !isClaudeCodeProxyEnvKey(key))
  )
  // Claude's own proxy overrides would otherwise bypass the managed listener and its progress tracking.
  const managed = managedProxyEnvironment(withoutClaudeProxy, managedProxyEndpoint)
  return {
    ...managed,
    CLAUDE_CODE_HTTPS_PROXY: managedProxyEndpoint,
    CLAUDE_CODE_HTTP_PROXY: managedProxyEndpoint,
    CLAUDE_CODE_ALL_PROXY: managedProxyEndpoint,
    CLAUDE_CODE_NO_PROXY: managed.NO_PROXY ?? ''
  }
}

/** True when the updater env names a proxy the managed capture route does not use. */
export function hasUncoveredUpdaterProxy(
  env: Readonly<Record<string, string>>,
  ownsEndpoint: (value: string) => boolean,
  policies: { http: CaptureUpstreamPolicy; https: CaptureUpstreamPolicy }
): boolean {
  const managedProxyUrls = new Set<string>()
  for (const policy of [policies.http, policies.https]) {
    if (policy.kind === 'http') {
      managedProxyUrls.add(policy.proxyUrl)
    }
  }
  for (const [key, raw] of Object.entries(env)) {
    if (!isProxyUrlEnvKey(key) || !raw.trim()) {
      continue
    }
    const normalized = normalizeProxyUrl(raw)
    if (!normalized.ok || !normalized.value) {
      return true
    }
    if (ownsEndpoint(raw) || ownsEndpoint(normalized.value)) {
      continue
    }
    if (!managedProxyUrls.has(normalized.value)) {
      return true
    }
  }
  return false
}
