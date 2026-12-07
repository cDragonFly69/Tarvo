import type { AgentSessionTurnUsage } from '../../../shared/agent-session/conversation-context/agent-session-turn-usage'
import type { PromptResponse } from '../generated/acp-protocol.generated'

/** agy reports uncached input separately; output already includes thought tokens. */
export function antigravityTurnUsage(
  response: PromptResponse,
  model: string | undefined
): AgentSessionTurnUsage | undefined {
  const usage = response.usage
  if (!usage) {
    return undefined
  }
  return {
    scope: 'turn',
    provider: 'antigravity',
    ...(model ? { model } : {}),
    tokens: {
      inputTokens: usage.inputTokens,
      cacheReadInputTokens: usage.cachedReadTokens ?? 0,
      cacheCreationInputTokens: usage.cachedWriteTokens ?? 0,
      outputTokens: usage.outputTokens
    }
  }
}
