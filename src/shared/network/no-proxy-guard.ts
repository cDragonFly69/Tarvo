export const PROTECTED_AI_PROVIDER_DOMAINS = [
  'anthropic.com',
  'claude.ai',
  'claude.com',
  'claudeusercontent.com',
  'clau.de',
  'openai.com',
  'chatgpt.com',
  'oaistatic.com',
  'oaiusercontent.com',
  'googleapis.com',
  'aistudio.google.com',
  'antigravity.google.com',
  'x.ai',
  'grok.com',
  'github.com',
  'githubcopilot.com',
  'deepseek.com',
  'cursor.sh',
  'cursor.com',
  'cursor.ai'
] as const

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1'] as const
const SAFE_LOCAL_TLDS = new Set(['local', 'localhost', 'internal', 'lan'])

function escapeRegExp(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
}

function stripHostPort(value: string): string {
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value)
  if (bracketed?.[1]) {
    return bracketed[1]
  }
  const hostPort = /^([^:]+):\d+$/.exec(value)
  return hostPort?.[1] ?? value
}

function normalizeCandidateHost(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[/?#]/)[0]!
    .toLowerCase()
  return stripHostPort(trimmed)
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
}

function matchesDomainOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

export function isProtectedAiDomain(host: string): boolean {
  const normalized = normalizeCandidateHost(host).replace(/^\*?\./, '')
  if (!normalized) {
    return false
  }
  return PROTECTED_AI_PROVIDER_DOMAINS.some((domain) =>
    matchesDomainOrSubdomain(normalized, domain)
  )
}

function wildcardMatchesHost(rulePattern: string, host: string): boolean {
  const normalized = rulePattern.startsWith('.') ? `*${rulePattern}` : rulePattern
  const regex = new RegExp(`^${normalized.split('*').map(escapeRegExp).join('.*')}$`)
  return regex.test(host)
}

/** Rejects universal wildcards, broad TLD wildcards, and any rule that would bypass AI provider domains. */
export function isDisallowedNoProxyRule(rawRule: string): boolean {
  const cleaned = normalizeCandidateHost(rawRule)
  if (!cleaned) {
    return false
  }
  if (cleaned === '*' || cleaned === '.*' || cleaned === '*.*') {
    return true
  }
  const strippedLeading = cleaned.replace(/^\*?\./, '')
  if (!strippedLeading) {
    return true
  }
  // Reject bare public TLD wildcards such as `*.com`, `.ai`, `*.io`, while allowing local-only suffixes.
  if (
    (cleaned.startsWith('*.') || cleaned.startsWith('.')) &&
    !strippedLeading.includes('.') &&
    !SAFE_LOCAL_TLDS.has(strippedLeading)
  ) {
    return true
  }
  if (
    PROTECTED_AI_PROVIDER_DOMAINS.some(
      (domain) =>
        matchesDomainOrSubdomain(strippedLeading, domain) ||
        matchesDomainOrSubdomain(domain, strippedLeading)
    )
  ) {
    return true
  }
  if (cleaned.includes('*')) {
    return PROTECTED_AI_PROVIDER_DOMAINS.some(
      (domain) =>
        wildcardMatchesHost(cleaned, domain) || wildcardMatchesHost(cleaned, `api.${domain}`)
    )
  }
  return false
}

export function sanitizeNoProxyRules(
  raw: string | null | undefined,
  options: { separator?: ',' | ';'; includeLoopback?: boolean } = {}
): string {
  const separator = options.separator ?? ','
  const rules: string[] = []
  for (const entry of (raw ?? '').split(/[;,\n]/)) {
    const trimmed = entry.trim()
    if (!trimmed || isDisallowedNoProxyRule(trimmed)) {
      continue
    }
    if (!rules.includes(trimmed)) {
      rules.push(trimmed)
    }
  }
  if (options.includeLoopback) {
    for (const host of LOOPBACK_HOSTS) {
      if (!rules.includes(host)) {
        rules.push(host)
      }
    }
  }
  return rules.join(separator)
}
