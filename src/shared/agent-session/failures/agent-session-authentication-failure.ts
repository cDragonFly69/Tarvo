import type { AgentSessionAccountKind } from './agent-session-availability'
import { agentSessionFailureFact, type ProviderDiagnostic } from './agent-session-failure'

export type AgentSessionAuthenticationSource = 'api' | 'official'

// These are provider error bodies observed on API routes, never ordinary assistant prose.
const API_QUOTA_EXHAUSTED =
  /current user is in debt\b|insufficient user quota\b|\u8BE5\u4EE4\u724C\u989D\u5EA6\u5DF2\u7528\u5C3D/iu

/** Called only for a protocol authentication error or an HTTP 401/403 failure. */
export function agentSessionAuthenticationFailure(input: {
  authentication?: AgentSessionAuthenticationSource
  account?: AgentSessionAccountKind
  status?: number
  detail?: ProviderDiagnostic
}) {
  const { authentication, account, status, detail } = input
  const kind =
    authentication === 'api'
      ? API_QUOTA_EXHAUSTED.test(detail?.text ?? '')
        ? 'usageLimitReached'
        : 'providerResponseFailed'
      : status === 403
        ? 'providerResponseFailed'
        : 'notSignedIn'
  return agentSessionFailureFact(kind, { account, detail })
}
