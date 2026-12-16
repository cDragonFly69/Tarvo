import { STARTUP_UPDATE_PROMPT_SUPPRESSION_ENV } from '../../shared/agent-launch/startup/agent-startup-update-prompt'
import { managedProxyEnvironment } from '../network/managed/proxy-environment'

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
  // Claude's own proxy override would otherwise bypass the managed listener and its progress tracking.
  return {
    ...managedProxyEnvironment(sanitized, managedProxyEndpoint),
    CLAUDE_CODE_HTTPS_PROXY: managedProxyEndpoint
  }
}
