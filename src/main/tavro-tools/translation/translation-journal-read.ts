import { setTimeout as delay } from 'node:timers/promises'
import type { IncomingTranslationRequest } from '../../../shared/tavro-tools/chat-translation-contract'
import { isRootAgentJournalItem } from '../../../shared/agent-session/journal/agent-session-journal-producer'
import {
  readAgentJournalTurn,
  readAgentJournalTurnOutcome
} from '../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { nativeChatProseToMarkdown } from '../../../shared/native-chat/transcript/row-content/native-chat-prose'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'

const JOURNAL_SETTLE_DELAYS_MS = [100, 250, 500, 1000, 2000]

// The visible reply can precede the final journal write. Only retry local reads, never translation.
export async function waitForTranslationReply(
  request: IncomingTranslationRequest
): Promise<string | null> {
  let reply = await readReply(request)
  for (const ms of JOURNAL_SETTLE_DELAYS_MS) {
    if (reply !== undefined) {
      break
    }
    await delay(ms)
    reply = await readReply(request)
  }
  return reply ?? null
}

export async function readCompletedTranslationReply(
  request: IncomingTranslationRequest
): Promise<string | null> {
  return (await readReply(request)) ?? null
}

async function readReply(request: IncomingTranslationRequest): Promise<string | null | undefined> {
  const host = getStructuredAgentSessionHost()
  const record = host?.deps.store.getConversation(request.sessionId)
  if (!host || record?.location.executionHostId !== 'local') {
    return null
  }
  const reads = await host.journalReads(request.sessionId)
  const item = await reads.item(request.itemId)
  if (!item || item.revision < request.revision) {
    return undefined
  }
  if (
    item.revision !== request.revision ||
    item.shortened ||
    !isRootAgentJournalItem(item) ||
    item.body.kind !== 'message' ||
    item.body.role !== 'assistant' ||
    item.turnScope?.kind !== 'turn'
  ) {
    return null
  }
  const turn = readAgentJournalTurn((await reads.itemBody(item.turnScope.turnItemId)) ?? undefined)
  if (!turn || turn.state === 'running') {
    return undefined
  }
  if (turn.state !== 'completed' || readAgentJournalTurnOutcome(turn) !== 'success') {
    return null
  }
  if (item.body.state === 'running') {
    return undefined
  }
  return (
    nativeChatProseToMarkdown(
      item.body.blocks.filter((block) => block.type === 'text' && !block.providerFrame)
    ) || null
  )
}
