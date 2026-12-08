import type { AgentJournalItemIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { parseJsonObject } from '../../../ai-vault/parsing/session-json-object'
import { timestampMs } from '../../../ai-vault/parsing/session-record-time'
import { asRecord } from '../../../ai-vault/parsing/session-record-fields'
import { decodeOmpTranscriptLine } from '../../transcript-decoding/transcript-line-decoders-omp'
import { createRustPiHistory } from './rust-pi-history'

export function createPiTranscriptCollector<T>(
  toItem: (message: NativeChatMessage, identity: AgentJournalItemIdentity) => T,
  identify: (line: string, lineIndex: number) => AgentJournalItemIdentity,
  signal?: AbortSignal
) {
  const history = createRustPiHistory(signal)
  return {
    record: history.record,
    drain: history.drain,
    project(keep: (item: T) => void): Promise<void> {
      return history.project(({ line, fallbackId, lineIndex }) => {
        const message = decodePiSessionEntryLine(line, fallbackId)
        if (message) {
          keep(toItem(message, identify(line, lineIndex)))
        }
      })
    },
    close: history.close
  }
}

/** Preserve branch/compaction summaries; skip system prompts and reuse the OMP decoder otherwise. */
export function decodePiSessionEntryLine(
  line: string,
  fallbackId: string
): NativeChatMessage | null {
  const record = parseJsonObject(line)
  if (!record) {
    return null
  }
  if (record.type === 'compaction' || record.type === 'branch_summary') {
    return piSummaryMessage(record, fallbackId)
  }
  return asRecord(record.message)?.role === 'system'
    ? null
    : decodeOmpTranscriptLine(line, fallbackId)
}

function piSummaryMessage(
  record: Record<string, unknown>,
  fallbackId: string
): NativeChatMessage | null {
  const summary = typeof record.summary === 'string' ? record.summary : ''
  if (record.type === 'branch_summary' && !summary) {
    return null
  }
  const timestamp = timestampMs(record.timestamp)
  return {
    id: typeof record.id === 'string' ? record.id : fallbackId,
    role: 'system',
    blocks: [{ type: 'text', text: summary }],
    timestamp: Number.isFinite(timestamp) ? timestamp : null,
    source: 'transcript'
  }
}
