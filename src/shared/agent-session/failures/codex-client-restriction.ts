import { agentSessionFailureFact } from './agent-session-failure'
import type { AgentSessionAccountKind } from './agent-session-availability'

export const CODEX_OFFICIAL_CLIENTS_ONLY = 'This account only allows Codex official clients'

/** Some providers append an unrelated response.failed event to the 403 JSON. */
export function isCodexClientRestriction(status: unknown, diagnostic: string): boolean {
  return status === 403 && diagnostic.includes(CODEX_OFFICIAL_CLIENTS_ONLY)
}

export function codexClientRestriction(
  status: unknown,
  diagnostic: string,
  account?: AgentSessionAccountKind
) {
  if (!isCodexClientRestriction(status, diagnostic)) {
    return null
  }
  return agentSessionFailureFact('codexOfficialClientRequired', {
    account,
    detail: { text: `HTTP 403: ${CODEX_OFFICIAL_CLIENTS_ONLY}`, audience: 'log' }
  })
}
