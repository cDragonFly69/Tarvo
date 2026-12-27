import type { ProviderRateLimits, RateLimitState, RateLimitWindow } from './rate-limit-types'
import { DEFAULT_QUOTA_RESERVE_PERCENT, quotaReserveReached } from './quota-reserve-threshold'

const AGENT_TO_PROVIDER: Readonly<Record<string, ProviderRateLimits['provider']>> = {
  codex: 'codex',
  claude: 'claude',
  antigravity: 'antigravity',
  grok: 'grok',
  opencode: 'opencode-go',
  'opencode-go': 'opencode-go',
  kimi: 'kimi',
  minimax: 'minimax',
  cursor: 'cursor',
  zcode: 'zcode',
  muse: 'muse'
}

export function agentToRateLimitProvider(
  agent: string | null | undefined
): ProviderRateLimits['provider'] | null {
  if (!agent) {
    return null
  }
  return Object.hasOwn(AGENT_TO_PROVIDER, agent) ? AGENT_TO_PROVIDER[agent] : null
}

export function readAgentRateLimits(
  state: RateLimitState | null | undefined,
  agent: string | null | undefined
): ProviderRateLimits | null {
  if (!state) {
    return null
  }
  const provider = agentToRateLimitProvider(agent)
  if (!provider) {
    return null
  }
  switch (provider) {
    case 'codex':
      return state.codex
    case 'claude':
      return state.claude
    case 'antigravity':
      return state.antigravity ?? null
    case 'grok':
      return state.grok
    case 'opencode-go':
      return state.opencodeGo
    case 'kimi':
      return state.kimi
    case 'minimax':
      return state.minimax
    case 'cursor':
      return state.cursor
    case 'zcode':
      return state.zcode
    case 'muse':
      return state.muse
  }
}

export function listRateLimitWindows(
  limits: ProviderRateLimits | null | undefined
): RateLimitWindow[] {
  if (!limits || limits.status === 'unavailable') {
    return []
  }
  const windows: RateLimitWindow[] = []
  if (limits.session) {
    windows.push(limits.session)
  }
  if (limits.weekly) {
    windows.push(limits.weekly)
  }
  if (limits.monthly) {
    windows.push(limits.monthly)
  }
  if (limits.buckets?.length) {
    for (const bucket of limits.buckets) {
      windows.push(bucket)
    }
  }
  return windows
}

export function findQuotaReserveWindow(
  limits: ProviderRateLimits | null | undefined,
  now: number = Date.now(),
  reservePercent: number = DEFAULT_QUOTA_RESERVE_PERCENT
): RateLimitWindow | null {
  for (const window of listRateLimitWindows(limits)) {
    if (window.resetsAt !== null && window.resetsAt <= now) {
      continue
    }
    if (quotaReserveReached(window.usedPercent, reservePercent)) {
      return window
    }
  }
  return null
}
