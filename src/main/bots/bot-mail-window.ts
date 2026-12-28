import { BOT_ITEM_MAIL_SENDER } from '../../shared/bots/bot-item-note-runs'
import { parseDispatchUtcMs } from '../runtime/orchestration/db/messages/dispatch-read-mail'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'

const WINDOW_MS = 15_000
type Mail = Pick<MessageRow, 'type' | 'created_at' | 'from_handle'>

export function batchableBotMail(row: Mail) {
  return (
    row.type === 'worker_done' ||
    row.type === 'escalation' ||
    row.from_handle === BOT_ITEM_MAIL_SENDER
  )
}

// Leave rows in the durable mailbox. Redrives share the original deadline, including after restart.
export function botMailWindow(wake: (id: string) => void) {
  const pending = new Map<string, { timer: NodeJS.Timeout; session: string }>()
  const cancel = (id: string) => {
    for (const [handle, item] of pending) {
      if (item.session === id) {
        clearTimeout(item.timer)
        pending.delete(handle)
      }
    }
  }
  const dispose = () => {
    for (const { timer } of pending.values()) {
      clearTimeout(timer)
    }
    pending.clear()
  }
  const hold = (id: string, mail: readonly Mail[], now = Date.now(), session = id) => {
    if (!mail.length || !mail.every(batchableBotMail)) {
      return false
    }
    const oldest = Math.min(...mail.map((row) => parseDispatchUtcMs(row.created_at)))
    const delay = oldest + WINDOW_MS - now
    if (!(delay > 0 && delay <= WINDOW_MS)) {
      return false
    }
    if (!pending.has(id)) {
      pending.set(id, {
        session,
        timer: setTimeout(() => {
          pending.delete(id)
          wake(id)
        }, delay).unref()
      })
    }
    return true
  }
  return Object.assign(hold, { cancel, dispose })
}
