import { mintAgentSessionOperationId } from '../structured-pointer/structured-pointer-operation-id'
import type {
  StructuredMailFollowUp,
  StructuredMailReportItem
} from '../structured-pointer/structured-mailbox-pointer-host-contract'
import type { StructuredMailResend } from './structured-mail-custody'
import { structuredAgentSessionBlocksTooLarge } from '../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import type { AgentJournalMessageItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  orchestrationMailNotice,
  type OrchestrationMailMessage
} from '../../../../../shared/agent-session/journal/agent-session-message-source'
import type { OrchestrationDb } from '../../db/orchestration-db'
import type { StructuredMailSendRow } from '../../db/messages/structured-mail-send-store'
import { runLifecycleWriteTransaction } from '../../db/lifecycle-write-transaction-runner'
import { structuredMailMessage, structuredMailSource } from './structured-mail-source'

type Input = Parameters<typeof structuredMailMessage>[0]

// Only combine whole local text. Image indices, external reply destinations and oversized pointers stay separate.
export async function renderMailBatch(
  base: Omit<Input, 'message' | 'followUp'>,
  group: Input['message'][],
  follow: StructuredMailFollowUp,
  report?: StructuredMailReportItem
): Promise<AgentJournalMessageItem | null> {
  const inputs = await Promise.all(
    group.map(async (message) => ({
      ...base,
      message,
      followUp: follow(base.db, message, base.sessionId!),
      reportItem: await report?.(base.db, message).catch(() => null)
    }))
  )
  const first = inputs[0]!
  if (inputs.length === 1) {
    return structuredMailMessage(first).body
  }
  let text = ''
  const messages: OrchestrationMailMessage[] = []
  for (const input of inputs) {
    const { body, whole } = structuredMailMessage(input)
    const block = body.blocks[0]
    const member = orchestrationMailNotice(body.from)?.messages[0]
    const ranges = member?.content
    if (
      !whole ||
      body.blocks.length !== 1 ||
      block?.type !== 'text' ||
      !member ||
      !ranges ||
      body.from?.senders.some((sender) => sender.toConversation)
    ) {
      return null
    }
    if (text) {
      text += '\n\n'
    }
    const shift = ([start, end]: readonly [number, number]) =>
      [text.length + start, text.length + end] as const
    messages.push({
      ...member,
      content: {
        subject: shift(ranges.subject),
        ...(ranges.body ? { body: shift(ranges.body) } : {}),
        ...(ranges.payload ? { payload: shift(ranges.payload) } : {})
      }
    })
    text += block.text
  }
  const blocks = [{ type: 'text' as const, text }]
  if (structuredAgentSessionBlocksTooLarge(blocks)) {
    return null
  }
  const from = structuredMailSource({ ...first, batch: inputs.map((i) => i.message) })
  return {
    kind: 'message',
    role: 'user',
    blocks,
    from: { ...from, orchestration: { ...from.orchestration, messages } }
  }
}

// All member stamps must commit before handing one operation to the host.
export function reserveMailBatch(
  db: OrchestrationDb,
  mailbox: string,
  id: string,
  ids: string[],
  again?: StructuredMailResend
) {
  const reuse = again && !again.renew ? again.row : null
  const now = Date.now()
  const operation = reuse?.operation_id ?? mintAgentSessionOperationId(now)
  const rows: StructuredMailSendRow[] = ids.map((message_id) => ({
    message_id,
    session_id: id,
    mailbox_handle: mailbox,
    operation_id: operation,
    minted_at_ms: reuse?.minted_at_ms ?? now
  }))
  if (rows.length === 1) {
    return db.reserveStructuredMailSend(rows[0]!, again?.row.operation_id) ? rows : null
  }
  const conflict = new Error('mail batch reservation changed')
  try {
    return runLifecycleWriteTransaction(db.db, 'reserve_mail_batch', () => {
      for (const row of rows) {
        if (!db.reserveStructuredMailSend(row)) {
          throw conflict
        }
      }
      return rows
    })
  } catch (error) {
    if (error === conflict) {
      return null
    }
    throw error
  }
}
