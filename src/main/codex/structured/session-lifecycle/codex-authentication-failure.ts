import { providerDiagnostic } from '../../../../shared/agent-session/failures/agent-session-failure'
import { codexClientRestriction } from '../../../../shared/agent-session/failures/codex-client-restriction'
import {
  agentSessionAuthenticationFailure,
  type AgentSessionAuthenticationSource
} from '../../../../shared/agent-session/failures/agent-session-authentication-failure'
import type { AgentSessionAccountKind } from '../../../../shared/agent-session/failures/agent-session-availability'
import {
  readCodexErrorAdditionalDetails,
  readCodexErrorInfo,
  readCodexErrorMessage
} from '../../app-server/codex-structured-thread-facts'

const HTTP_ERROR_KINDS = [
  'httpConnectionFailed',
  'responseStreamConnectionFailed',
  'responseStreamDisconnected',
  'responseTooManyFailedAttempts'
]

/** The protocol proves an authentication failure; the launch determines whose credentials failed. */
export function codexAuthenticationFailure(
  payload: unknown,
  account?: AgentSessionAccountKind,
  authentication?: AgentSessionAuthenticationSource
) {
  const info = readCodexErrorInfo(payload)
  if (
    info?.error !== 'unauthorized' &&
    !((info?.status === 401 || info?.status === 403) && HTTP_ERROR_KINDS.includes(info.error))
  ) {
    return null
  }
  const message = readCodexErrorMessage(payload)
  const additional = readCodexErrorAdditionalDetails(payload)
  const text = [message, additional && additional !== message ? additional : null]
    .filter((part): part is string => part !== null)
    .join('\n')
  const restriction = codexClientRestriction(info.status, text, account)
  if (restriction) {
    return restriction
  }
  return agentSessionAuthenticationFailure({
    authentication,
    account,
    status: typeof info.status === 'number' ? info.status : undefined,
    detail: providerDiagnostic(text, 'person')
  })
}
