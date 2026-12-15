// Each retry attempt gets a journal row; the transcript displays only the latest in a run.

import {
  agentSessionFailureFact,
  providerDiagnostic,
  readProviderRetry
} from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import { codexClientRestriction } from '../../../../shared/agent-session/failures/codex-client-restriction'
import type { AgentJournalStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
import {
  boundPayload,
  PROVIDER_FRAME_PAYLOAD_LIMITS
} from '../../../native-chat/agent-session-journal/item-lifecycle/journal-payload-bounds'
import type { CodexStructuredSessionEvent } from '../session-lifecycle/codex-structured-session-state'
import {
  readCodexErrorAdditionalDetails,
  readCodexErrorInfo,
  readCodexErrorMessage,
  readCodexErrorWillRetry
} from '../../app-server/codex-structured-thread-facts'

/** Retryable stream errors do not end the turn. */
export function isCodexProviderRetryFrame(event: CodexStructuredSessionEvent): boolean {
  return (
    event.type === 'notification' &&
    event.method === 'error' &&
    readCodexErrorWillRetry(event.params)
  )
}

export function codexProviderRetryRowBody(payload: unknown): AgentJournalStatusItem {
  const message = readCodexErrorMessage(payload)
  const additionalDetails = readCodexErrorAdditionalDetails(payload)
  const info = readCodexErrorInfo(payload)
  const refusal = codexClientRestriction(info?.status, `${message}\n${additionalDetails}`)
  const detail = message && !refusal ? providerDiagnostic(message, 'person') : undefined
  const cause = refusal
    ? refusal.detail?.text
    : additionalDetails?.trim() !== message?.trim()
      ? additionalDetails
      : undefined
  const retry = readProviderRetry({ ...info, cause })
  const words = agentSessionFailureWords(
    agentSessionFailureFact('providerRetrying', {
      ...(detail ? { detail } : {}),
      ...(retry ? { retry } : {})
    }),
    { surface: 'row', agentName: TUI_AGENT_DISPLAY_NAMES.codex }
  )
  if (refusal) {
    return { kind: 'status', tone: 'warning', ...words }
  }
  return {
    kind: 'status',
    tone: 'warning',
    ...words,
    providerFrame: {
      provider: 'codex',
      kind: 'notification:error',
      payload: boundPayload(JSON.stringify(payload), PROVIDER_FRAME_PAYLOAD_LIMITS)
    }
  }
}
