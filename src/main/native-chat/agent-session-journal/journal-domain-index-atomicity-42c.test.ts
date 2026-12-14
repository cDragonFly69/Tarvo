// @tavro-isolated-worker -- Uses owned SQL workers against a private profile.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type {
  AgentJournalCursor,
  AgentJournalItemIdentity
} from '../../../shared/agent-session/journal/agent-session-journal-identity'
import { agentJournalItemKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import Database from '../../sqlite/sync-database'
import { readAgentSessionHistoryFrame } from '../agent-session-wire/publication/history/agent-session-history-page'
import { journalDomainDatabasePath } from './database/journal-host-database'
import { JournalSqlDatabase } from './database/journal-sql-database'
import { AgentSessionJournal } from './journal-store'
import type { JournalLifecycleBatchInput } from './journal-store-contracts'
import {
  journalSqlReaderPath,
  journalSqlWorkerPath
} from './journal-sql-worker-bundle.test-fixture'
import type { JournalLifecycleMutationInput } from './writing/journal-lifecycle-mutation'

const SESSION = 'synthetic-index-42c'
const SETTLEMENT = 'synthetic-late-settlement-42c'
const KEEP: AgentJournalItemIdentity = {
  provider: 'codex',
  threadId: 'synthetic-thread',
  turnId: 'synthetic-turn',
  ordinal: 1
}
const REMOVE: AgentJournalItemIdentity = { ...KEEP, ordinal: 2 }
const KEEP_KEY = agentJournalItemKey(KEEP)
const REMOVE_KEY = agentJournalItemKey(REMOVE)
const OLD_TEXT = 'previous root prompt'
const NEW_TEXT = 'revised root prompt 🧭'
const REMOVED_TEXT = 'root prompt to be removed'
function userPrompt(
  identity: AgentJournalItemIdentity,
  text: string
): JournalLifecycleMutationInput {
  return {
    kind: 'item',
    identity,
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] },
    turnScope: { kind: 'thread' }
  }
}
async function withJournal<T>(
  directory: string,
  run: (journal: AgentSessionJournal) => Promise<T>
): Promise<T> {
  const errors: unknown[] = []
  const database = await JournalSqlDatabase.open(directory, {
    readerPath: journalSqlReaderPath(),
    writerPath: journalSqlWorkerPath(),
    onMaintenanceError: (e) => errors.push(e)
  })
  try {
    const journal = await AgentSessionJournal.open({
      database,
      identity: {
        sessionId: SESSION,
        workspaceId: 'synthetic-workspace',
        hostId: 'synthetic-host',
        agent: 'codex',
        providerHandle: null
      },
      now: () => 1_800_000_000_000,
      onRecoveryFailure: (e) => errors.push(e)
    })
    try {
      const result = await run(journal)
      expect(errors).toEqual([])
      return result
    } finally {
      await journal.close()
    }
  } finally {
    await database.close()
  }
}
function itemView(item: AgentJournalRenderItem | null) {
  return item?.body.kind === 'message'
    ? { itemId: item.itemId, revision: item.revision, blocks: item.body.blocks }
    : null
}
const promptView = (itemId: string, revision: number, text: string) => ({
  itemId,
  revision,
  blocks: [{ type: 'text', text }]
})
async function history(journal: AgentSessionJournal, after?: AgentJournalCursor) {
  const { result } = await readAgentSessionHistoryFrame(
    journal,
    after
      ? { sessionId: SESSION, direction: 'after', cursor: after }
      : { sessionId: SESSION, direction: 'tail' },
    {}
  )
  expect(result.ok).toBe(true)
  return {
    items: result.page.items.map(itemView),
    removed: result.page.removedItemIds,
    cursor: result.page.liveCursor
  }
}
function withConnection<T>(filename: string, readonly: boolean, run: (db: Database) => T): T {
  const db = new Database(filename, { fileMustExist: true, timeout: 5000, readonly })
  try {
    return run(db)
  } finally {
    db.close()
  }
}
function installLateFailure(filename: string): void {
  // Fixed fixture identities; this trigger can only touch the private database created by this test.
  withConnection(filename, false, (db) =>
    db.exec(`CREATE TRIGGER synthetic_final_settlement_42c
    BEFORE INSERT ON journal_settlements
    WHEN NEW.session_id='${SESSION}' AND NEW.settlement_id='${SETTLEMENT}'
    BEGIN
      SELECT CASE WHEN
        EXISTS (SELECT 1 FROM journal_items INDEXED BY journal_items_status_prompt
          WHERE session_id=NEW.session_id AND epoch=NEW.epoch AND hidden=0 AND prompt=1
          AND item_id='${KEEP_KEY}' AND revision=2)
        AND NOT EXISTS (SELECT 1 FROM journal_items INDEXED BY journal_items_status_prompt
          WHERE session_id=NEW.session_id AND epoch=NEW.epoch AND hidden=0 AND prompt=1
          AND item_id='${REMOVE_KEY}')
        AND EXISTS (SELECT 1 FROM journal_item_tombstones
          WHERE session_id=NEW.session_id AND epoch=NEW.epoch AND item_id='${REMOVE_KEY}' AND revision=2)
        AND EXISTS (SELECT 1 FROM journal_events e JOIN journal_chat_state c
          ON c.session_id=e.session_id AND c.epoch=e.epoch AND c.last_sequence=e.sequence
          WHERE e.session_id=NEW.session_id AND e.epoch=NEW.epoch
          AND json_extract(e.changes_json,'$.items[0].itemId')='${KEEP_KEY}'
          AND json_extract(e.changes_json,'$.items[0].revision')=2
          AND json_extract(e.changes_json,'$.removedItemIds[0]')='${REMOVE_KEY}')
        THEN RAISE(ABORT,'synthetic refusal after index revision and history event')
        ELSE RAISE(ABORT,'synthetic fault did not reach late write')
      END;
    END;`)
  )
}
function durableView(filename: string, epoch: string) {
  return withConnection(filename, true, (db) => ({
    items: db
      .prepare(`SELECT item_id,ordinal,revision,prompt FROM journal_items
      WHERE session_id=? AND epoch=? ORDER BY ordinal`)
      .all(SESSION, epoch),
    tombstones: db
      .prepare(`SELECT item_id,revision FROM journal_item_tombstones
      WHERE session_id=? AND epoch=? ORDER BY item_id`)
      .all(SESSION, epoch),
    events: db
      .prepare(`SELECT sequence,changes_json FROM journal_events
      WHERE session_id=? AND epoch=? ORDER BY sequence`)
      .all(SESSION, epoch),
    settlements: db
      .prepare(`SELECT settlement_id FROM journal_settlements
      WHERE session_id=? AND epoch=? ORDER BY settlement_id`)
      .all(SESSION, epoch)
  }))
}
// Closes and reopens both SQL workers across WAL rollback and retry.
it('reopens a rolled-back journal on its old cursor before an exactly-once retry', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-journal-index-42c-'))
  const filename = journalDomainDatabasePath(directory)
  const operation: JournalLifecycleBatchInput = {
    settlementId: SETTLEMENT,
    fence: 1,
    mutations: [userPrompt(KEEP, NEW_TEXT), { kind: 'tombstone', identity: REMOVE }]
  }
  const original = promptView(KEEP_KEY, 1, OLD_TEXT)
  const removed = promptView(REMOVE_KEY, 1, REMOVED_TEXT)
  const revised = promptView(KEEP_KEY, 2, NEW_TEXT)
  const expectOriginal = async (journal: AgentSessionJournal, before: AgentJournalCursor) => {
    expect(await history(journal)).toEqual({
      items: [original, removed],
      removed: [],
      cursor: before
    })
    expect(await history(journal, before)).toEqual({ items: [], removed: [], cursor: before })
    expect(itemView(await journal.reads.promptItem('first'))).toEqual(original)
    expect(itemView(await journal.reads.promptItem('last'))).toEqual(removed)
  }
  try {
    const { before, oldPlacement, baseline } = await withJournal(directory, async (journal) => {
      const before = await journal.appendLifecycleBatch({
        settlementId: 'synthetic-found-42c',
        fence: 1,
        mutations: [userPrompt(KEEP, OLD_TEXT), userPrompt(REMOVE, REMOVED_TEXT)]
      })
      await expectOriginal(journal, before)
      const oldPlacement = (await journal.reads.promptItem('first'))?.sequence
      const baseline = durableView(filename, before.epoch)
      const publications: number[] = []
      const unobserve = journal.observeCommits((value) => publications.push(value.cursor.sequence))
      try {
        installLateFailure(filename)
        await expect(journal.appendLifecycleBatch(operation)).rejects.toThrow(
          'synthetic refusal after index revision and history event'
        )
        expect(journal.cursor()).toEqual(before)
        await expectOriginal(journal, before)
        expect(durableView(filename, before.epoch)).toEqual(baseline)
        expect(publications).toEqual([])
        return { before, oldPlacement, baseline }
      } finally {
        unobserve()
      }
    })

    const { after, committed } = await withJournal(directory, async (journal) => {
      // New readers must see the previous commit before this failed settlement is retried.
      expect(journal.openingCursor()).toEqual(before)
      await expectOriginal(journal, before)
      expect(durableView(filename, before.epoch)).toEqual(baseline)
      withConnection(filename, false, (db) =>
        db.exec('DROP TRIGGER synthetic_final_settlement_42c')
      )

      const publications: number[] = []
      const unobserve = journal.observeCommits((value) => publications.push(value.cursor.sequence))
      try {
        const after = await journal.appendLifecycleBatch(operation)
        expect(after).toEqual({ ...before, sequence: before.sequence + 1 })
        expect(await history(journal, before)).toEqual({
          items: [revised],
          removed: [REMOVE_KEY],
          cursor: after
        })
        expect(await history(journal)).toEqual({ items: [revised], removed: [], cursor: after })
        const last = await journal.reads.promptItem('last')
        expect(itemView(last)).toEqual(revised)
        expect(last?.sequence).toBe(oldPlacement)
        const committed = durableView(filename, before.epoch)
        expect(committed.items).toEqual([{ ...baseline.items[0], revision: 2 }])
        expect(committed.tombstones).toEqual([{ item_id: REMOVE_KEY, revision: 2 }])
        expect(committed.events).toHaveLength(baseline.events.length + 1)
        expect(
          committed.settlements.filter((row) => row.settlement_id === SETTLEMENT)
        ).toHaveLength(1)
        expect(await journal.appendLifecycleBatch(operation)).toEqual(after)
        expect(publications).toEqual([after.sequence])
        expect(durableView(filename, before.epoch)).toEqual(committed)
        return { after, committed }
      } finally {
        unobserve()
      }
    })
    await withJournal(directory, async (journal) => {
      expect(journal.openingCursor()).toEqual(after)
      expect(await journal.appendLifecycleBatch(operation)).toEqual(after)
      expect(await history(journal, before)).toEqual({
        items: [revised],
        removed: [REMOVE_KEY],
        cursor: after
      })
      expect(await history(journal, after)).toEqual({ items: [], removed: [], cursor: after })
      expect(itemView(await journal.reads.promptItem('last'))).toEqual(revised)
      expect(durableView(filename, before.epoch)).toEqual(committed)
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}, 20_000)
