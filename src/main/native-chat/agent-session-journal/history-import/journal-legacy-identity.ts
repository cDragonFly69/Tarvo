// Read identity from the same raw line as content. Claude UUIDs survive forks; other legacy IDs
// are import-scoped because rollout IDs lack stable structured turn/ordinal identity.

import type { AgentType } from '../../../../shared/agent-status/contracts/agent-status-types'
import type { AgentJournalItemIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { NativeChatTranscriptAgent } from '../../../../shared/native-chat/native-chat-agent-support'
import type { ProviderRustHistoryEvent } from '../../transcript-history/provider/rust-provider-history'

export type LegacyIdentityTracker = {
  /** Observe every raw line, including discarded ones, to keep decoder identities aligned. */
  identify(line: string, lineIndex: number): AgentJournalItemIdentity
}

export function resolveLegacyImportIdentity(input: {
  transcriptAgent: NativeChatTranscriptAgent
  agent: AgentType
  sessionId: string
  decodedMessageIdentities?: true
  recordId?: string
  messageId: string
  line: string
  lineIndex: number
  providerEvent?: ProviderRustHistoryEvent
  tracker: LegacyIdentityTracker
}): AgentJournalItemIdentity {
  if (input.transcriptAgent === 'codex') {
    if (input.recordId || input.decodedMessageIdentities) {
      return {
        provider: 'legacy',
        agent: input.agent,
        sessionId: input.sessionId,
        recordId: input.recordId ?? input.messageId
      }
    }
    return input.tracker.identify(input.line, input.lineIndex)
  }
  if (input.decodedMessageIdentities) {
    return {
      provider: 'legacy',
      agent: input.agent,
      sessionId: input.sessionId,
      recordId: input.messageId
    }
  }
  if (input.providerEvent && input.transcriptAgent === 'claude') {
    return input.providerEvent.claudeUuid
      ? {
          provider: 'claude',
          sessionId: input.providerEvent.claudeSessionId ?? input.sessionId,
          uuid: input.providerEvent.claudeUuid
        }
      : {
          provider: 'legacy',
          agent: input.agent,
          sessionId: input.sessionId,
          recordId: `#${input.lineIndex}`
        }
  }
  if (input.providerEvent) {
    return {
      provider: 'legacy',
      agent: input.agent,
      sessionId: input.sessionId,
      recordId: input.providerEvent.recordId ?? `#${input.lineIndex}`
    }
  }
  return input.tracker.identify(input.line, input.lineIndex)
}

export function createLegacyIdentityTracker(input: {
  transcriptAgent: NativeChatTranscriptAgent
  agent: AgentType
  sessionId: string
}): LegacyIdentityTracker {
  return {
    identify: (line, index) => ({
      provider: 'legacy',
      agent: input.agent,
      sessionId: input.sessionId,
      recordId: legacyRecordId(line, index, input.transcriptAgent === 'codex')
    })
  }
}

/** Line position is stable only within a given import; prefer stored IDs when available. */
function legacyRecordId(line: string, lineIndex: number, nestedItem: boolean): string {
  const record = parseRecord(line)
  const payload = record?.payload
  const item =
    nestedItem && payload && typeof payload === 'object' && 'item' in payload ? payload.item : null
  const id =
    stringField(item, 'id') ??
    stringField(payload, 'id') ??
    stringField(record, 'id') ??
    stringField(record, 'uuid')
  return id ?? `#${lineIndex}`
}

function parseRecord(line: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(line)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function stringField(source: unknown, key: string): string | null {
  if (!source || typeof source !== 'object') {
    return null
  }
  const value = (source as Record<string, unknown>)[key]
  return typeof value === 'string' && value ? value : null
}
