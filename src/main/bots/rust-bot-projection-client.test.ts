import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { makeTestBotItem } from '../../shared/bots/bot-item.test-fixture'
import { botItemsChangeScope, type BotChangeScope } from '../../shared/bots/bot-change-scope'
import type { BotWorkerSummary } from '../../shared/bots/bot-work-list'
import { botActiveWorkSection } from './bot-active-work'
import { createBotActiveWorkReader } from './bot-active-work-read'
import { BotChangeNotices } from './bot-change-notices'
import { BOT_TAVRO_CLI } from './bot-preamble'
import { createRustBotProjectionClient } from './rust-bot-projection-client'

const rustBinaryPath = resolve(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

const clients: { dispose(): void }[] = []

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.dispose()
  }
})

describe('RustBotProjectionClient (Domain 8.3)', () => {
  it('fails explicitly when tavro-rust binary is missing without silent fallback', async () => {
    const client = createRustBotProjectionClient('/nonexistent/tavro-rust-binary')
    clients.push(client)

    await expect(
      client.reduceBotChangeNotices([{ botIds: ['b1'], kinds: ['items'], urgent: true }])
    ).rejects.toThrow()
    await expect(
      client.classifyBotPhaseChange({
        kind: 'moved',
        to: 'needs-you',
        botIdFromWorkspace: 'b1',
        workerPane: false
      })
    ).rejects.toThrow()
    await expect(client.normalizeBotWorkRows([])).rejects.toThrow()
    await expect(
      client.projectBotActiveWork({ items: [], workers: [], now: 1000, cliCommand: BOT_TAVRO_CLI })
    ).rejects.toThrow()

    // BotChangeNotices in Rust mode must surface the missing-binary error instead of emitting a TS fallback.
    const emitted: BotChangeScope[] = []
    const errors: unknown[] = []
    const notices = new BotChangeNotices({
      emit: (scope) => emitted.push(scope),
      hasBots: () => true,
      useRustProjection: true,
      reduceBatch: (scopes) => client.reduceBotChangeNotices(scopes),
      onError: (err) => errors.push(err),
      delayMs: 500
    })
    notices.changed({ botIds: ['b1'], kinds: ['items'], urgent: true })
    await new Promise((r) => setTimeout(r, 50))
    notices.dispose()

    expect(emitted).toHaveLength(0)
    expect(errors).toHaveLength(1)
  })

  it.runIf(existsSync(rustBinaryPath))(
    'executes notice reduction, phase classification, row normalization, and active-work projection against real tavro-rust',
    async () => {
      const client = createRustBotProjectionClient(rustBinaryPath)
      clients.push(client)

      // 1. Notice reduction & BUG-004 urgent fast-path
      const urgentScope = botItemsChangeScope([
        { uid: 'item-1', ownerBotId: 'b1', status: 'needs_you' }
      ])!
      const reduced = await client.reduceBotChangeNotices([
        { botIds: ['b1'], kinds: ['workers'] },
        urgentScope
      ])
      expect(reduced.urgent).toBe(true)
      expect(reduced.flushImmediately).toBe(true)
      expect(reduced.notice.urgent).toBe(true)
      expect(reduced.notice.namesItems).toBe(true)
      expect(reduced.notice.itemUids).toEqual({ b1: ['item-1'] })

      const accessReduced = await client.reduceBotChangeNotices([{ kinds: ['access'] }])
      expect(accessReduced.urgent).toBe(true)
      expect(accessReduced.flushImmediately).toBe(true)
      expect(accessReduced.notice.urgent).toBe(true)

      // 2. Phase classification
      const phase = await client.classifyBotPhaseChange({
        kind: 'moved',
        to: 'needs-you',
        botIdFromWorkspace: 'b1',
        workerPane: true,
        groupId: 'grp-1'
      })
      expect(phase.ignore).toBe(false)
      expect(phase.urgent).toBe(true)
      expect(phase.scopes).toEqual([
        { botIds: ['b1'], kinds: ['status', 'workers'], urgent: true, bypassReadInterval: true },
        { kinds: ['groups'], groupIds: ['grp-1'], urgent: true, bypassReadInterval: true }
      ])

      // 3. Work row normalization & deduplication
      const normalized = await client.normalizeBotWorkRows([
        {
          id: 'row-1',
          generation: 2,
          bot_id: 'b1',
          source: 'slack',
          external_id: 'T1:C1:1.0',
          task_id: 'task-1',
          dispatch_id: 'disp-1',
          host: 'local',
          current: 1,
          asked_in_app: 0,
          created_at: 1000,
          closed_at: null,
          close_reason: null
        },
        {
          id: 'row-1',
          generation: 2,
          bot_id: 'b1',
          source: 'slack',
          external_id: 'T1:C1:1.0',
          task_id: 'task-1',
          dispatch_id: 'disp-1',
          host: 'local',
          current: 1,
          asked_in_app: 0,
          created_at: 1000,
          closed_at: null,
          close_reason: null
        },
        {
          id: 'row-skip',
          generation: 1,
          bot_id: 'b1',
          source: 'future_connector',
          external_id: 'x',
          task_id: 't',
          dispatch_id: 'd',
          host: 'local',
          current: 1,
          asked_in_app: 0,
          created_at: 2000,
          closed_at: null,
          close_reason: null
        }
      ])
      expect(normalized).toEqual([
        {
          rowId: 'row-1',
          generation: 2,
          botId: 'b1',
          address: { source: 'slack', externalId: 'T1:C1:1.0' },
          taskId: 'task-1',
          dispatchId: 'disp-1',
          host: 'local',
          current: true,
          askedInApp: false,
          createdAt: 1000,
          closedAt: null,
          closeReason: null
        }
      ])

      // 4. Active-work projection parity with TS (including NEL whitespace + UTF-16 + ranking + dedup)
      const items = [
        makeTestBotItem(1, {
          title: '\u0085Working [idle] `item`\u0085',
          status: 'working',
          lastActivityAt: 200,
          lastEventId: 'e1'
        }),
        makeTestBotItem(2, {
          title: 'Urgent decision',
          status: 'needs_you',
          lastActivityAt: 100,
          lastEventId: 'e2',
          chat: { id: 'chat-home', kind: 'home', title: 'Home' },
          question: {
            eventId: 'e2',
            text: 'Context',
            gist: 'Context',
            decisions: [{ question: 'Deploy now?', replies: [] }]
          },
          links: [
            {
              kind: 'dispatch',
              ref: 'd-linked',
              latest: null,
              title: 'Linked',
              state: 'working',
              host: null,
              startedAt: 0,
              settledAt: null,
              report: null,
              pr: null
            }
          ]
        }),
        makeTestBotItem(3, {
          title: 'Snoozed',
          status: 'needs_you',
          snoozedUntil: 9999,
          lastActivityAt: 50,
          lastEventId: 'e3'
        })
      ]
      const workers: BotWorkerSummary[] = [
        {
          id: 'w1',
          title: 'Linked worker',
          agent: 'claude',
          state: 'working',
          dispatchId: 'd-linked',
          workspace: 'ws-1',
          server: null,
          pr: null,
          startedAt: 10,
          source: { source: 'app', title: null }
        },
        {
          id: 'w2',
          title: 'Own worker',
          agent: 'codex',
          state: 'working',
          dispatchId: 'd-own',
          workspace: 'ws-2',
          server: null,
          pr: {
            number: 88,
            url: 'https://github.com/acme/repo/pull/88',
            state: 'open',
            checks: 'pending',
            review: null,
            headSha: 'abc'
          },
          startedAt: 20,
          source: { source: 'app', title: null }
        }
      ]
      const expectedTs = botActiveWorkSection(items, workers, { unread: 2, now: 1000 })
      const actualRust = await client.projectBotActiveWork({
        items,
        workers,
        unread: 2,
        now: 1000,
        cliCommand: BOT_TAVRO_CLI
      })
      expect(actualRust).toEqual(expectedTs)

      // 5. BotChangeNotices end-to-end with real tavro-rust reducer (urgent bypasses 500ms quiet window)
      const emitted: BotChangeScope[] = []
      const notices = new BotChangeNotices({
        emit: (scope) => emitted.push(scope),
        hasBots: () => true,
        useRustProjection: true,
        reduceBatch: (scopes) => client.reduceBotChangeNotices(scopes),
        delayMs: 500
      })
      notices.changed({ botIds: ['b1'], kinds: ['workers'] })
      await new Promise((r) => setTimeout(r, 40))
      expect(emitted).toHaveLength(1)

      // During 500ms quiet window, urgent needs_you flushes immediately (<150ms, well before 500ms).
      const beforeUrgent = Date.now()
      notices.changed(urgentScope)
      await new Promise((r) => setTimeout(r, 80))
      notices.dispose()
      expect(emitted).toHaveLength(2)
      expect(Date.now() - beforeUrgent).toBeLessThan(400)
      expect(emitted[1]?.urgent).toBe(true)
      expect(emitted[1]?.itemUids).toEqual({ b1: ['item-1'] })

      // 6. Production createBotActiveWorkReader executes via Rust
      const reader = createBotActiveWorkReader()
      const section = await reader(
        'b1',
        {
          items: async (status) => ({
            items:
              status === 'needs_you'
                ? [{ number: 2, lastActivityAt: 100 }]
                : status === 'working'
                  ? [{ number: 1, lastActivityAt: 200 }]
                  : [],
            counts: { needs_you: 1, working: 1, waiting: 0 }
          }),
          views: async () => items,
          workers: async () => workers
        },
        1000
      )
      expect(section.text).toContain('#2 needs you: "Urgent decision"')
      expect(section.needsYou?.[0]?.line).toBe('#2 "Urgent decision" asks: "Deploy now?"')
    }
  )
})
