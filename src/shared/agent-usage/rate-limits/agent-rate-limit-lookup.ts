import type { ProviderRateLimits, RateLimitState, RateLimitWindow } from './rate-limit-types'
import { DEFAULT_QUOTA_RESERVE_PERCENT, quotaReserveReached } from './quota-reserve-threshold'
import {
  antigravityGatewayAccountId,
  subscriptionAccountId
} from '../../cc-switch/cc-switch-subscriptions'
import type { CcSwitchRouteBinding, CcSwitchSelection } from '../../cc-switch/cc-switch-types'

const EXPLICIT_API_KEY_ENV_BY_AGENT: Readonly<Record<string, readonly string[]>> = {
  claude: [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_BASE_URL',
    'CLAUDE_CODE_USE_BEDROCK',
    'CLAUDE_CODE_USE_VERTEX'
  ],
  grok: ['XAI_API_KEY', 'GROK_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL'],
  opencode: ['OPENCODE_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
  'opencode-go': ['OPENCODE_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
  minimax: ['MINIMAX_API_KEY', 'ANTHROPIC_API_KEY'],
  kimi: ['KIMI_API_KEY', 'MOONSHOT_API_KEY'],
  cursor: ['CURSOR_API_KEY'],
  zcode: ['ZCODE_API_KEY', 'ZHIPU_API_KEY'],
  antigravity: ['GEMINI_API_KEY', 'GOOGLE_API_KEY']
}

export function hasExplicitAgentApiKeyEnv(
  agent: string | null | undefined,
  env: Readonly<Record<string, string | undefined>> | null | undefined
): boolean {
  if (!agent || !env) {
    return false
  }
  const keys = EXPLICIT_API_KEY_ENV_BY_AGENT[agent]
  if (!keys) {
    return false
  }
  return keys.some((key) => typeof env[key] === 'string' && env[key].trim().length > 0)
}

export function isCcSwitchApiKeyRoute(
  binding: Pick<CcSwitchRouteBinding, 'route' | 'source'> | null | undefined
): boolean {
  if (!binding) {
    return false
  }
  if (
    binding.source === 'official' ||
    subscriptionAccountId(binding.route.providerId) !== undefined ||
    antigravityGatewayAccountId(binding.route.providerId) !== undefined
  ) {
    return false
  }
  return true
}

export function isSessionPayAsYouGoSelection(args: {
  agent: string
  selection: CcSwitchSelection | null | undefined
  agentDefaultEnv?: Readonly<Record<string, string | undefined>> | null
}): boolean {
  if (args.agent === 'dsh') {
    return true
  }
  const { selection } = args
  if (selection) {
    const routeProviderId = selection.route?.providerId
    if (routeProviderId) {
      return (
        subscriptionAccountId(routeProviderId) === undefined &&
        antigravityGatewayAccountId(routeProviderId) === undefined
      )
    }
    if (selection.nativeAccount?.kind === 'api-key') {
      return true
    }
    const effective = selection.effectiveRoute
    if (
      effective?.authentication === 'api' &&
      (!effective.providerId ||
        (subscriptionAccountId(effective.providerId) === undefined &&
          antigravityGatewayAccountId(effective.providerId) === undefined))
    ) {
      return true
    }
  }
  return hasExplicitAgentApiKeyEnv(args.agent, args.agentDefaultEnv)
}

const AGENT_TO_PROVIDER: Readonly<Record<string, ProviderRateLimits['provider']>> = {
  codex: 'codex',
  claude: 'claude',
  'claude-agent-teams': 'claude',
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
