import type { NetworkSource } from '../../../shared/network/managed-network'
import { loopbackHost, normalizeHost } from './network-policy'

const CLAUDE_ORIGIN_SUFFIXES = ['anthropic.com', 'claude.ai', 'claude.com'] as const

export function isClaudeOriginHost(host: string): boolean {
  const normalized = normalizeHost(host)
  if (!normalized) {
    return false
  }
  return CLAUDE_ORIGIN_SUFFIXES.some(
    (suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`)
  )
}

/** Any request to Claude, whoever sends it: a `claude` typed in a terminal, or a browser page. */
export function isClaudeTraffic(entry: { source: NetworkSource; host: string }): boolean {
  return !loopbackHost(entry.host) && (entry.source === 'claude' || isClaudeOriginHost(entry.host))
}
