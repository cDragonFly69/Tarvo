import type { IncomingTranslationRequest } from '../../../shared/dravion-tools/chat-translation-contract'
import { isRootAgentJournalItem } from '../../../shared/agent-session/journal/agent-session-journal-producer'
import {
  readAgentJournalTurn,
  readAgentJournalTurnOutcome
} from '../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { nativeChatProseToMarkdown } from '../../../shared/native-chat/transcript/row-content/native-chat-prose'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'

export async function readCompletedTranslationReply(
  request: IncomingTranslationRequest
): Promise<string | null> {
  const host = getStructuredAgentSessionHost()
  const record = host?.deps.store.getConversation(request.sessionId)
  if (!host || record?.location.executionHostId !== 'local') {
    return null
  }
  const reads = await host.journalReads(request.sessionId)
  const item = await reads.item(request.itemId)
  if (
    !item ||
    item.revision !== request.revision ||
    item.shortened ||
    !isRootAgentJournalItem(item) ||
    item.body.kind !== 'message' ||
    item.body.role !== 'assistant' ||
    item.body.state === 'running' ||
    item.turnScope?.kind !== 'turn'
  ) {
    return null
  }
  const turn = readAgentJournalTurn((await reads.itemBody(item.turnScope.turnItemId)) ?? undefined)
  if (turn?.state !== 'completed' || readAgentJournalTurnOutcome(turn) !== 'success') {
    return null
  }
  return (
    nativeChatProseToMarkdown(
      item.body.blocks.filter((block) => block.type === 'text' && !block.providerFrame)
    ) || null
  )
}
