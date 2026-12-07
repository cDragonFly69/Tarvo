import { randomUUID } from 'node:crypto'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
  agentSessionModelSelectionText,
  type AgentSessionModelSelection
} from '../../../../shared/agent-session/options/agent-session-model-selection'
import { sameCcSwitchRouteSource } from '../../../cc-switch/cc-switch-session-policy'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'
import {
  applyAgentSessionRecordCommand,
  type AgentSessionRecordCommand
} from '../../../runtime/agent-session/records/agent-session-record-command'
import {
  composeJournalOperationReceipts,
  type JournalOperationReceipt
} from '../../agent-session-journal/writing/journal-row-writer'
import type { AgentSessionTurnContext } from '../operations/structured-agent-session-turns'

/** Save the selected route and its visible history mark in the same journal transaction. */
export async function commitStructuredAgentSessionModelSelection(
  store: Pick<AgentSessionRecordStore, 'getRecord' | 'updateRecord' | 'conversationReceipts'>,
  ctx: Pick<AgentSessionTurnContext, 'sessionId' | 'journal'> & {
    operationReceipt?: JournalOperationReceipt
  },
  command: Extract<AgentSessionRecordCommand, { kind: 'cc-switch-route' | 'pick-option' }>,
  options: { check?: () => void; sourceName?: string } = {}
) {
  const before = store.getRecord(ctx.sessionId)
  if (!before) {
    throw new Error('This chat is unavailable.')
  }
  options.check?.()
  const { record: after } = applyAgentSessionRecordCommand(before, command)
  const sameSource =
    (!before.ccSwitch && !after.ccSwitch) ||
    sameCcSwitchRouteSource(before.ccSwitch, after.ccSwitch ?? null)
  const beforeModel = before.options?.model || null
  const model = after.options?.model || null
  const beforeEffort =
    before.options?.effort?.trim() || before.ccSwitch?.route.effort?.trim() || undefined
  const effort = after.options?.effort?.trim() || after.ccSwitch?.route.effort?.trim() || undefined
  if (sameSource && beforeModel === model && beforeEffort === effort) {
    return store.updateRecord(ctx.sessionId, command, options.check)
  }
  const binding = after.ccSwitch
  const modelSelection: AgentSessionModelSelection = {
    model,
    source: !binding ? 'client' : binding.source === 'official' ? 'subscription' : 'api',
    ...(binding ? { sourceName: options.sourceName ?? binding.route.providerId } : {}),
    ...(effort ? { effort } : {})
  }
  const receipt = store.conversationReceipts.modelSelection(ctx.sessionId, command, options.check)
  await ctx.journal.appendItem(
    { provider: 'tavro', clientMessageId: `model-selection:${randomUUID()}` },
    {
      kind: 'status',
      presentation: AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
      text: agentSessionModelSelectionText(modelSelection),
      modelSelection
    },
    { fence: before.lease.runtimeFence, turnScope: AGENT_JOURNAL_THREAD_SCOPE },
    ctx.operationReceipt ? composeJournalOperationReceipts(receipt, ctx.operationReceipt) : receipt
  )
  return store.getRecord(ctx.sessionId)!
}
