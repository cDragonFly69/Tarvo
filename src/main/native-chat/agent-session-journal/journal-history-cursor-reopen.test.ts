import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { AgentSessionHistoryPage } from '../../../shared/agent-session/agent-session-wire'
import { openJournalDomainDatabase } from './database/journal-domain-database'
import { readJournalDomainHistoryPage } from './journal-domain-history-page'
import { message, messageFixture, target } from './journal-sql-message.test-fixture'

function itemView(page: AgentSessionHistoryPage) {
  return page.items.map(({ itemId, revision, body }) => ({
    itemId,
    revision,
    blocks: body.kind === 'message' ? body.blocks : []
  }))
}

async function saveHistoryAndCursor(path: string) {
  const first = openJournalDomainDatabase(path)
  try {
    const { commit } = messageFixture(first.db)
    await commit(message('first', 'a'))
    const before = readJournalDomainHistoryPage(first.db, {
      sessionId: target.sessionId,
      direction: 'tail'
    })
    expect(before.ok).toBe(true)
    expect(itemView(before.page)).toEqual([
      { itemId: 'tavro:a', revision: 1, blocks: [{ type: 'text', text: 'first' }] }
    ])
    const cursor = before.page.liveCursor
    if (!cursor) {
      throw new Error('tail page did not publish a resume cursor')
    }
    await commit(message('修订 🧭', 'a'))
    await commit(message('second', 'b'))
    return cursor
  } finally {
    first.db.close()
  }
}

it('resumes from a saved client cursor after reopening the journal without losing or duplicating a revision', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tavro-history-cursor-'))
  try {
    const path = join(dir, 'journal.db')
    const oldCursor = await saveHistoryAndCursor(path)

    const reopened = openJournalDomainDatabase(path)
    try {
      const resume = (cursor: typeof oldCursor) =>
        readJournalDomainHistoryPage(reopened.db, {
          sessionId: target.sessionId,
          direction: 'after',
          cursor
        })
      const resumed = resume(oldCursor)
      expect(resumed.ok).toBe(true)
      const items = [
        { itemId: 'tavro:a', revision: 2, blocks: [{ type: 'text', text: '修订 🧭' }] },
        { itemId: 'tavro:b', revision: 1, blocks: [{ type: 'text', text: 'second' }] }
      ]
      expect(itemView(resumed.page)).toEqual(items)
      expect(resumed.page.hasNewer).toBe(false)
      const caughtUp = resumed.page.window.nextCursor
      expect(caughtUp).toEqual(resumed.page.liveCursor)
      expect(caughtUp.epoch).toBe(oldCursor.epoch)
      expect(caughtUp.sequence).toBeGreaterThan(oldCursor.sequence)
      const duplicate = resume(caughtUp)
      expect(duplicate.ok).toBe(true)
      expect(duplicate.page.items).toEqual([])
      expect(duplicate.page.window.nextCursor).toEqual(caughtUp)
      const reset = resume({ ...oldCursor, epoch: 'stale-synthetic-epoch' })
      expect(reset).toMatchObject({ ok: false, reset: 'epoch_changed' })
      expect(itemView(reset.page)).toEqual(items)
      expect(reset.page.liveCursor).toEqual(caughtUp)
    } finally {
      reopened.db.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
