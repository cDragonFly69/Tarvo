export const CLAUDE_TEST_MODELS = ['sonnet', 'haiku', 'opus'] as const
export type ClaudeTestModel = (typeof CLAUDE_TEST_MODELS)[number]
export type ClaudeReadiness = {
  version?: string
  status:
    | 'signedIn'
    | 'signedOut'
    | 'missing'
    | 'auth'
    | 'quota'
    | 'model'
    | 'restricted'
    | 'network'
    | 'service'
    | 'timeout'
    | 'unknown'
    | 'ready'
}
export type CheckClaude = (confirmedModel?: ClaudeTestModel) => Promise<ClaudeReadiness>
