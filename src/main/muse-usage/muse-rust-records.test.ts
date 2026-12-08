import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import {
  aggregateUsageEventsWithRust,
  createRustUsageAccumulator
} from '../usage/rollups/rust-usage-aggregation'
import { attributeUsageEvent } from '../usage/worktree-attribution/usage-event-attribution'
import { decodeMuseRawBatch } from './rust-muse-records'
import type { MuseUsageAttributedEvent, MuseUsageParseContext, MuseUsageParsedEvent } from './types'

test('real raw batches preserve frozen identities, contexts and the complete normalized projection', async () => {
  const fixture: {
    initial: MuseUsageParseContext
    steps: { line: string; context: MuseUsageParseContext; events: MuseUsageParsedEvent[] }[]
  } = JSON.parse(
    await readFile(
      join(process.cwd(), 'native/tavro-rust/crates/tavro-usage/tests/fixtures/muse-records.json'),
      'utf8'
    )
  )
  const options = { nowMs: Date.parse('2026-12-08T00:00:00Z'), locale: 'en-US' }
  const accumulator = createRustUsageAccumulator('muse', 'retained', {
    ...options,
    rawRecords: true
  })
  const occurrences = new Map<string, number>()
  const expected: MuseUsageAttributedEvent[] = []
  let context = fixture.initial
  try {
    for (const step of fixture.steps) {
      const batch = decodeMuseRawBatch(
        await accumulator.parseRawBatch([Buffer.from(step.line)], context, false),
        1,
        false
      )
      expect(batch.context).toEqual(step.context)
      context = batch.context
      expect(batch.events).toEqual(
        step.events.map((event, index) => {
          const occurrence = occurrences.get(event.eventKey) ?? 0
          occurrences.set(event.eventKey, occurrence + 1)
          return {
            index,
            lineIndex: 0,
            timestamp: event.timestamp,
            cwd: event.cwd,
            eventKey: `${event.eventKey}#${occurrence}`
          }
        })
      )
      for (const [index, event] of step.events.entries()) {
        // Overflow is a separate failure case; it must never enter a successful projection.
        if (!Number.isFinite(event.totalTokens)) {
          continue
        }
        const attributed = attributeUsageEvent(event, () => null)
        if (attributed) {
          expected.push(attributed)
          await accumulator.attributeRawRecords([{ ...attributed, index }])
        }
      }
    }
    expect(await accumulator.finalize()).toEqual(
      await aggregateUsageEventsWithRust('muse', expected, 'retained', options)
    )
  } finally {
    await accumulator.abort()
  }
})

test('raw token overflow fails the process instead of returning null totals', async () => {
  const accumulator = createRustUsageAccumulator('muse', 'retained', { rawRecords: true })
  try {
    const batch = decodeMuseRawBatch(
      await accumulator.parseRawBatch(
        [
          Buffer.from(
            JSON.stringify({
              recorded_at: 1796601600000000,
              payload_type: 'runtime.session',
              payload: {
                event: {
                  kind: 'model_completed',
                  usage: { input_tokens: 1e308, output_tokens: 1e308 }
                }
              }
            })
          )
        ],
        { sessionId: 'overflow', cwd: null, currentModel: null },
        false
      ),
      1,
      false
    )
    const attributed = attributeUsageEvent(batch.events[0], () => null)
    expect(attributed).not.toBeNull()
    await accumulator.attributeRawRecords([attributed!])
    await expect(accumulator.finalize()).rejects.toThrow('token counts must be finite')
  } finally {
    await accumulator.abort()
  }
})
