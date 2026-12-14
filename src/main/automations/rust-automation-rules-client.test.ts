import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { botWorkingNow, type BotWorkHours } from '../../shared/bots/bot-work-hours'
import {
  latestAutomationOccurrenceAtOrBefore,
  nextAutomationOccurrenceAfter
} from '../../shared/automations/scheduling/automation-schedule-occurrences'
import { WAIT_EXPIRY_MS } from '../../shared/automation-once'
import { createRustAutomationRulesClient } from './rust-automation-rules-client'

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

describe('RustAutomationRulesClient (Domain 8.4)', () => {
  it('fails explicitly when tavro-rust binary is missing without silent fallback', async () => {
    const client = createRustAutomationRulesClient('/nonexistent/tavro-rust-binary')
    clients.push(client)

    await expect(
      client.evaluateDueWindow({
        enabled: true,
        createdAt: 0,
        nextRunAt: 0,
        dtstart: 0,
        rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0',
        timezone: 'UTC',
        missedRunGraceMinutes: 5,
        runs: [],
        now: 1000
      })
    ).rejects.toThrow()

    await expect(
      client.evaluateBotWorkHours({
        workHours: {
          timeZone: 'UTC',
          windows: [{ startMinute: 540, endMinute: 1020, weekdays: [2] }]
        },
        trigger: 'scheduled',
        now: 1000
      })
    ).rejects.toThrow()

    await expect(
      client.evaluateEventTrigger({
        enabled: true,
        createdAt: 0,
        missedRunGraceMinutes: 5,
        triggers: [{ id: 'trg-1', source: 'github', event: 'comment' }],
        event: {
          triggerId: 'trg-1',
          source: 'github',
          event: 'comment',
          key: 'ev-1',
          occurredAt: 1000
        },
        runs: [],
        now: 1000
      })
    ).rejects.toThrow()

    await expect(
      client.computeNextOccurrence({
        rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0',
        dtstart: 0,
        after: 1000,
        timezone: 'UTC'
      })
    ).rejects.toThrow()

    await expect(
      client.computeLatestOccurrence({
        rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0',
        dtstart: 0,
        now: 1000,
        timezone: 'UTC'
      })
    ).rejects.toThrow()
  })

  it.runIf(existsSync(rustBinaryPath))(
    'evaluates due windows, work hours, event triggers, and schedule parity against real tavro-rust',
    async () => {
      const client = createRustAutomationRulesClient(rustBinaryPath)
      clients.push(client)

      // 1. Schedule occurrence parity (RRULE, Vixie Cron, DST spring-forward & fall-back)
      const schedules: { rrule: string; dtstart: number; now: number; timezone: string }[] = [
        {
          rrule: 'FREQ=DAILY;BYHOUR=12;BYMINUTE=0',
          dtstart: Date.parse('2026-11-27T00:00:00Z'),
          now: Date.parse('2026-11-27T12:01:00Z'),
          timezone: 'UTC'
        },
        {
          rrule: '30 9 15 * 1',
          dtstart: Date.parse('2026-06-01T00:00:00Z'),
          now: Date.parse('2026-06-01T10:00:00Z'),
          timezone: 'UTC'
        },
        {
          rrule: '30 2 * * *',
          dtstart: Date.parse('2026-03-08T05:00:00Z'),
          now: Date.parse('2026-03-08T08:00:00Z'),
          timezone: 'America/New_York'
        },
        {
          rrule: '30 1 * * *',
          dtstart: Date.parse('2026-11-01T04:00:00Z'),
          now: Date.parse('2026-11-01T07:00:00Z'),
          timezone: 'America/New_York'
        }
      ]
      for (const s of schedules) {
        const rustNext = await client.computeNextOccurrence({
          rrule: s.rrule,
          dtstart: s.dtstart,
          after: s.now,
          timezone: s.timezone
        })
        const tsNext = nextAutomationOccurrenceAfter(s.rrule, s.dtstart, s.now, s.timezone)
        expect(rustNext).toBe(tsNext)

        const rustLatest = await client.computeLatestOccurrence({
          rrule: s.rrule,
          dtstart: s.dtstart,
          now: s.now,
          timezone: s.timezone
        })
        const tsLatest = latestAutomationOccurrenceAtOrBefore(s.rrule, s.dtstart, s.now, s.timezone)
        expect(rustLatest).toBe(tsLatest)
      }

      // 2. Due run window: one-shot deadline, expiry, deferred runs, and missed grace window
      const created = Date.parse('2026-11-01T00:00:00Z')
      const deadline = Date.parse('2026-11-10T09:00:00Z')
      const onceDecision = await client.evaluateDueWindow({
        enabled: true,
        createdAt: created,
        nextRunAt: deadline,
        dtstart: created,
        rrule: 'FREQ=DAILY;BYHOUR=0;BYMINUTE=0',
        timezone: 'UTC',
        missedRunGraceMinutes: 5,
        once: { by: deadline },
        runs: [
          {
            id: 'deferred-1',
            status: 'pending',
            trigger: 'event',
            errorCode: 'botOutsideWorkHours'
          }
        ],
        now: deadline
      })
      expect(onceDecision.deferredRunIds).toEqual(['deferred-1'])
      expect(onceDecision.action).toBe('once_already_claimed')

      const expiredDecision = await client.evaluateDueWindow({
        enabled: true,
        createdAt: created,
        nextRunAt: created + WAIT_EXPIRY_MS,
        dtstart: created,
        rrule: 'FREQ=DAILY;BYHOUR=0;BYMINUTE=0',
        timezone: 'UTC',
        missedRunGraceMinutes: 5,
        once: {},
        runs: [],
        now: created + WAIT_EXPIRY_MS
      })
      expect(expiredDecision.action).toBe('once_expire')
      expect(expiredDecision.due).toBe(true)

      // 3. Work hours: overnight cross-timezone window + nextAvailableAt + TS parity
      const overnightHours: BotWorkHours = {
        timeZone: 'Asia/Shanghai',
        windows: [{ startMinute: 22 * 60, endMinute: 6 * 60, weekdays: [6] }]
      }
      const offDutyTs = Date.parse('2026-11-27T13:30:00Z') // Fri 21:30 CST
      const onDutyTailTs = Date.parse('2026-11-27T18:00:00Z') // Sat 02:00 CST (Fri tail)

      const offEval = await client.evaluateBotWorkHours({
        workHours: overnightHours,
        trigger: 'event',
        now: offDutyTs
      })
      expect(offEval.workingNow).toBe(botWorkingNow({ workHours: overnightHours }, offDutyTs))
      expect(offEval.workingNow).toBe(false)
      expect(offEval.allowed).toBe(false)
      expect(offEval.holdErrorCode).toBe('botOutsideWorkHours')
      expect(offEval.nextAvailableAt).toBe(Date.parse('2026-11-27T14:00:00Z'))

      const tailEval = await client.evaluateBotWorkHours({
        workHours: overnightHours,
        trigger: 'scheduled',
        now: onDutyTailTs
      })
      expect(tailEval.workingNow).toBe(botWorkingNow({ workHours: overnightHours }, onDutyTailTs))
      expect(tailEval.workingNow).toBe(true)
      expect(tailEval.allowed).toBe(true)

      const manualEval = await client.evaluateBotWorkHours({
        workHours: overnightHours,
        trigger: 'manual',
        now: offDutyTs
      })
      expect(manualEval.workingNow).toBe(false)
      expect(manualEval.allowed).toBe(true)

      // 4. Event trigger admission, filter matching, dedupe, and grace window
      const evResult = await client.evaluateEventTrigger({
        enabled: true,
        createdAt: Date.parse('2026-11-27T08:00:00Z'),
        missedRunGraceMinutes: 5,
        hasOnce: false,
        triggers: [
          {
            id: 'trg-gh',
            source: 'github',
            event: 'comment',
            in: ['acme/app'],
            textContains: 'deploy',
            subject: 'acme/app#42',
            from: ['alice']
          }
        ],
        event: {
          triggerId: 'trg-gh',
          source: 'github',
          event: 'comment',
          key: 'ev-100',
          subject: 'acme/app#42',
          occurredAt: Date.parse('2026-11-27T09:00:00Z'),
          actorId: 'alice',
          place: 'acme/app',
          text: 'Ready to DEPLOY!'
        },
        runs: [],
        now: Date.parse('2026-11-27T09:01:00Z'),
        matchFilters: true
      })
      expect(evResult.decision).toBe('admit')
      expect(evResult.takesAutomation).toBe(true)
      expect(evResult.filterMatched).toBe(true)

      const deduped = await client.evaluateEventTrigger({
        enabled: true,
        createdAt: Date.parse('2026-11-27T08:00:00Z'),
        missedRunGraceMinutes: 5,
        hasOnce: false,
        triggers: [{ id: 'trg-gh', source: 'github', event: 'comment' }],
        event: {
          triggerId: 'trg-gh',
          source: 'github',
          event: 'comment',
          key: 'ev-folded',
          occurredAt: Date.parse('2026-11-27T09:00:00Z')
        },
        runs: [
          {
            id: 'run-42',
            status: 'pending',
            trigger: 'event',
            eventKey: 'ev-latest',
            eventOccurredAt: Date.parse('2026-11-27T09:00:30Z'),
            eventKeys: ['ev-folded']
          }
        ],
        now: Date.parse('2026-11-27T09:01:00Z'),
        matchFilters: false
      })
      expect(deduped.decision).toBe('deduped_existing_run')
      expect(deduped.duplicateRunId).toBe('run-42')
      expect(deduped.latestEventRunId).toBe('run-42')

      // 5. BUG-001 capacity limit enforcement
      await expect(
        client.evaluateBotWorkHours({
          workHours: {
            timeZone: 'UTC',
            windows: Array.from({ length: 129 }, () => ({
              startMinute: 0,
              endMinute: 60,
              weekdays: [1]
            }))
          },
          trigger: 'scheduled',
          now: offDutyTs
        })
      ).rejects.toThrow(/exceed limit/i)
    }
  )
})
