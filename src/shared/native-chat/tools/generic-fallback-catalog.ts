import { agentRuntimeId } from '../agent-runtime'

export type TavroFallbackAgentTransport = 'acp-structured' | 'tui-only'

export type TavroFallbackAgentEntry = {
  readonly agentId: string
  readonly transport: TavroFallbackAgentTransport
  readonly reason: string
}

/**
 * Verified inventory of Tavro's other registered agents that intentionally route to the `generic`
 * fallback slot rather than impersonating a dedicated native timeline.
 */
export const TAVRO_GENERIC_FALLBACK_AGENTS: readonly TavroFallbackAgentEntry[] = [
  {
    agentId: 'omp',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'kimi',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'kiro',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'goose',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'aug',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'kilo',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'mimo-code',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'droid',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'qwen-code',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'cline',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'devin',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'codebuddy',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'workbuddy',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'doubao',
    transport: 'acp-structured',
    reason: 'Uses ACP structured sessions; no dedicated native timeline yet'
  },
  {
    agentId: 'muse',
    transport: 'tui-only',
    reason: 'TUI-only launcher; no public structured timeline protocol integrated'
  },
  {
    agentId: 'zcode',
    transport: 'tui-only',
    reason: 'TUI-only launcher; no public structured timeline protocol integrated'
  },
  {
    agentId: 'aider',
    transport: 'tui-only',
    reason: 'TUI-only launcher; no public structured timeline protocol integrated'
  },
  {
    agentId: 'amp',
    transport: 'tui-only',
    reason: 'TUI-only launcher; no public structured timeline protocol integrated'
  },
  {
    agentId: 'crush',
    transport: 'tui-only',
    reason: 'TUI-only launcher; no public structured timeline protocol integrated'
  },
  {
    agentId: 'prime-agent',
    transport: 'tui-only',
    reason: 'TUI-only launcher; no public structured timeline protocol integrated'
  }
] as const

export function isExplicitGenericFallbackAgent(agent: string | undefined): boolean {
  return agentRuntimeId(agent) === 'generic'
}
