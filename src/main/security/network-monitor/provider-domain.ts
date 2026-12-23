import type { NetworkMonitorAgentId } from '../../../shared/security/network-monitor-types'

const PROVIDER_DOMAINS: Record<string, string> = {
  claude: 'api.anthropic.com',
  'claude-agent-teams': 'api.anthropic.com',
  codex: 'api.openai.com',
  antigravity: 'daily-cloudcode-pa.googleapis.com',
  grok: 'x.ai',
  cursor: 'api.cursor.com',
  deepseek: 'api.deepseek.com',
  dsh: 'api.deepseek.com'
}

export function providerTrafficDomain(agent: string): string {
  return PROVIDER_DOMAINS[agent.trim().toLowerCase()] ?? 'api.github.com'
}

/**
 * Host suffixes owned by one provider. Antigravity is the only Google-hosted agent this app
 * launches, so shared Google endpoints (GenAI, Cloud Code, Play, www, avatars) fall back to it.
 */
const PROVIDER_HOST_SUFFIXES: readonly (readonly [NetworkMonitorAgentId, readonly string[]])[] = [
  [
    'antigravity',
    [
      'cloudcode-pa.googleapis.com',
      'daily-cloudcode-pa.googleapis.com',
      'aicode.googleapis.com',
      'generativelanguage.googleapis.com',
      'sandbox.googleapis.com',
      'play.googleapis.com',
      'www.googleapis.com',
      'lh3.googleusercontent.com',
      'aistudio.google.com',
      'makersuite.google.com',
      'antigravity.google.com'
    ]
  ],
  ['claude', ['anthropic.com', 'claude.ai', 'claudeusercontent.com', 'clau.de']],
  ['codex', ['openai.com', 'chatgpt.com', 'oaistatic.com', 'oaiusercontent.com']],
  ['grok', ['x.ai', 'grok.com']],
  ['cursor', ['cursor.sh', 'cursor.com', 'cursor.ai']],
  ['deepseek', ['deepseek.com']]
]

function stripScheme(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]+:\/\//, '')
}

function normalizeHost(input: string): string {
  return stripScheme(input)
    .split(/[/?#:]/)[0]
    .replace(/\.$/, '')
}

function matchesDomain(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`)
}

/** Best-effort provider attribution for hosts seen without a usable session tag. */
export function providerForHost(hostInput: string): NetworkMonitorAgentId | null {
  const host = normalizeHost(hostInput)
  if (!host) {
    return null
  }
  const bare = stripScheme(hostInput).split(/[/?#]/)[0]
  for (const [agent, suffixes] of PROVIDER_HOST_SUFFIXES) {
    if (suffixes.some((suffix) => matchesDomain(host, suffix) || matchesDomain(bare, suffix))) {
      return agent
    }
  }
  return null
}
