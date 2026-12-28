import { createRootDispatch } from '../../db/root-dispatch-test-fixture'
import { expect, it } from 'vitest'
import { OrchestrationDb } from '../../db/orchestration-db'
import { renderMailBatch, reserveMailBatch } from './structured-mail-batch'
import { settleStructuredMailAttempt } from './structured-mail-custody'
import { BOT_ITEM_MAIL_SENDER } from '../../../../../shared/bots/bot-item-note-runs'

it('admits a burst as one operation but verifies and retires every original message independently', async () => {
  const db = new OrchestrationDb(':memory:')
  const sessionId = '11111111-1111-4111-8111-111111111111'
  const mailboxHandle = `tavro_session_id:${sessionId}`
  try {
    const runId = 'run_legacy_local'
    const task = db.createTask({ runId, spec: 'work' })
    const senderPaneKey = 'tab_worker:22222222-2222-4222-9222-222222222222'
    const dispatch = createRootDispatch(db, task.id, 'term_worker', senderPaneKey)
    const messages = [
      db.insertMessage({
        from: 'term_worker',
        to: mailboxHandle,
        type: 'worker_done',
        runId,
        senderPaneKey,
        payload: JSON.stringify({ taskId: task.id, dispatchId: dispatch.id, outcome: 'succeeded' }),
        subject: 'done',
        body: 'verified'
      }),
      db.insertMessage({
        from: 'term_other',
        to: mailboxHandle,
        type: 'escalation',
        subject: 'blocked',
        body: 'need help'
      }),
      db.insertMessage({
        from: BOT_ITEM_MAIL_SENDER,
        to: mailboxHandle,
        type: 'status',
        tavroAuthored: 'item-mail',
        subject: 'Owner reply',
        body: 'continue',
        payload: '{}'
      })
    ]
    const body = await renderMailBatch(
      {
        db,
        sessionId,
        mailboxHandle,
        dispatchId: null,
        cliCommand: 'tavro',
        senderSnapshot: () => ({ name: 'worker', agent: null })
      },
      messages,
      () => undefined
    )
    expect(body?.blocks).toHaveLength(1)
    expect(body?.from?.senders).toHaveLength(3)
    const rows = reserveMailBatch(
      db,
      mailboxHandle,
      sessionId,
      messages.map((m) => m.id)
    )!
    expect(new Set(rows.map((row) => row.operation_id)).size).toBe(1)
    expect(db.getStructuredMailSends(mailboxHandle)).toHaveLength(3)
    for (const row of rows) {
      settleStructuredMailAttempt(
        db,
        row,
        { state: { kind: 'accepted' }, epoch: 'test', body, withdrawal: 'unknown' },
        () => 'owed'
      )
      expect(
        db.getMessageById(row.message_id)?.read,
        db.getMessageById(row.message_id)?.subject
      ).toBeTruthy()
    }
    expect(db.getTask(task.id)?.status).toBe('completed')
    expect(db.getStructuredMailSends(mailboxHandle)).toHaveLength(0)
  } finally {
    db.close()
  }
})

it('rolls back the whole reservation when another pass owns a member', () => {
  const db = new OrchestrationDb(':memory:')
  const mailbox = 'term_main'
  try {
    const add = () =>
      db.insertMessage({ from: 'term_worker', to: mailbox, type: 'escalation', subject: 'hold' }).id
    const first = add()
    const last = add()
    reserveMailBatch(db, mailbox, 'home', [last])
    expect(reserveMailBatch(db, mailbox, 'home', [first, last])).toBeNull()
    expect(db.getStructuredMailSend(mailbox, first)).toBeUndefined()
    expect(db.getMessageById(first)?.delivered_at).toBeNull()
  } finally {
    db.close()
  }
})
