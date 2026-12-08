import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { parseCodexUsageFile } from './codex-rollout-file-parse'
import { createRustUsageAccumulator } from '../usage/rollups/rust-usage-aggregation'
import { parseRustCodexBatch } from './rust-codex-records'
import { attributeCodexUsageEvent } from './codex-usage-event-attribution'
import { codexUsageAggregation } from './codex-usage-aggregation'
import type {
  CodexUsageAttributedEvent,
  CodexUsageParseContext,
  CodexUsageParsedEvent
} from './types'

const NOW = Date.parse('2026-12-08T00:00:00Z')
const META = JSON.stringify({ type: 'session_meta', payload: { id: 's', cwd: '/a' } })
const PADDING = JSON.stringify({ type: 'response_item', payload: { text: 'x'.repeat(13000) } })
const TURN = JSON.stringify({
  type: 'turn_context',
  payload: { turn_id: 'fork-turn', cwd: '/b', model: 'synthetic' }
})
function usage(total: number, timestamp = '2026-12-07T00:00:00Z'): string {
  return JSON.stringify({
    type: 'event_msg',
    timestamp,
    payload: { type: 'token_count', info: { total_token_usage: { input_tokens: total } } }
  })
}

test('real Rust batches match frozen events, contexts and final projection', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(NOW)
  const cases: {
    name: string
    initial: CodexUsageParseContext
    steps: { line: string; context: CodexUsageParseContext; event: CodexUsageParsedEvent | null }[]
  }[] = JSON.parse(
    await readFile(
      join(process.cwd(), 'native/tavro-rust/crates/tavro-usage/tests/fixtures/codex-records.json'),
      'utf8'
    )
  )
  try {
    for (const scenario of cases) {
      const accumulator = createRustUsageAccumulator('codex', 'retained', {
        rawRecords: true,
        nowMs: NOW,
        locale: 'en-US'
      })
      try {
        const rows = scenario.steps.map((step, index) => ({
          raw: Buffer.from(step.line),
          endOffset: index + 1,
          terminated: true
        }))
        const batch = await parseRustCodexBatch(accumulator, rows, scenario.initial)
        expect(batch.context, scenario.name).toEqual(scenario.steps.at(-1)!.context)
        expect(batch.events, scenario.name).toEqual(
          scenario.steps.flatMap((step, index) =>
            step.event
              ? [
                  {
                    index,
                    eventKey: step.event.eventKey,
                    cwd: step.event.cwd,
                    timestamp: step.event.timestamp
                  }
                ]
              : []
          )
        )
        for (const row of batch.events) {
          const attribution = attributeCodexUsageEvent(row, () => null)
          if (attribution) {
            await accumulator.attributeRawRecords([attribution])
          }
        }
        const expected: CodexUsageAttributedEvent[] = []
        for (const step of scenario.steps) {
          if (!step.event) {
            continue
          }
          const attributed = attributeCodexUsageEvent(step.event, () => null)
          if (attributed) {
            expected.push(attributed)
          }
        }
        expect(await accumulator.finalize(), scenario.name).toEqual(
          codexUsageAggregation.aggregate(expected, 'retained')
        )
      } finally {
        await accumulator.abort()
      }
    }
  } finally {
    now.mockRestore()
  }
})

test('CRLF checkpoints reread tail context, retain deferred totals and reject rewritten prefixes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'codex-rust-resume-'))
  const file = join(directory, 'rollout.jsonl')
  const now = vi.spyOn(Date, 'now').mockReturnValue(NOW)
  try {
    const prefix = `${[META, PADDING, usage(100)].join('\r\n')}\r\n`
    await writeFile(file, prefix + TURN)
    const committed: string[] = []
    const first = await parseCodexUsageFile(file, () => null, {
      commitEventKey: (key) => committed.push(key)
    })
    expect(first.sessions[0].totalInputTokens).toBe(100)
    expect(committed).toEqual(['2026-12-07T00:00:00Z|100,0,0,0,100|'])
    expect(first.parseResumeState).toMatchObject({
      parsedBytes: Buffer.byteLength(prefix),
      currentCwd: '/a',
      currentModel: null,
      previousTotals: { inputTokens: 100 }
    })
    await appendFile(file, `\r\n${usage(120)}\r\n`)
    const resumed = await parseCodexUsageFile(file, () => null, {
      resume: { state: first.parseResumeState!, previous: first }
    })
    const complete = await parseCodexUsageFile(file, () => null)
    expect(resumed).toEqual(complete)
    expect(resumed.sessions[0]).toMatchObject({ eventCount: 2, totalInputTokens: 120 })
    expect(resumed.parseResumeState).toMatchObject({ currentCwd: '/b', currentTurnId: 'fork-turn' })
    const deferred = await parseCodexUsageFile(file, () => null, {
      canClaimEventKey: (key) => key.startsWith('fork-turn')
    })
    expect(deferred.sessions[0]).toMatchObject({ eventCount: 1, totalInputTokens: 20 })
    expect(deferred.hasDeferredClaims).toBe(true)
    await writeFile(file, (await readFile(file, 'utf8')).replace('"id":"s"', '"id":"t"'))
    const rewritten = await parseCodexUsageFile(file, () => null, {
      resume: { state: resumed.parseResumeState!, previous: resumed }
    })
    expect(rewritten.sessions.map((session) => session.sessionId)).toEqual(['t'])
    expect(rewritten.sessions[0].totalInputTokens).toBe(120)
    await appendFile(file, usage(140))
    const partialEvent = await parseCodexUsageFile(file, () => null)
    expect(partialEvent.sessions[0].totalInputTokens).toBe(140)
    expect(partialEvent.parseResumeState).toBeNull()
  } finally {
    now.mockRestore()
    await rm(directory, { recursive: true, force: true })
  }
})

test('copied suffix baselines, fork identity and failed input preserve claim ownership', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'codex-rust-claims-'))
  const file = join(directory, 'copy.jsonl')
  try {
    const prefix = `${META}\n${PADDING}\n`
    const records = `${[TURN, usage(100), usage(130)].join('\n')}\n`
    await writeFile(file, prefix + records)
    const keys = new Set<string>()
    const original = await parseCodexUsageFile(file, () => null, {
      commitEventKey: (key) => keys.add(key)
    })
    expect(original.sessions[0].totalInputTokens).toBe(130)
    await writeFile(
      file,
      (prefix + records).replace('"id":"s"', '"id":"copy"').replaceAll('00:00:00Z', '01:00:00Z')
    )
    const copy = await parseCodexUsageFile(file, () => null, {
      canClaimEventKey: (key) => !keys.has(key)
    })
    expect(copy.sessions).toEqual([])
    expect(copy.hasDeferredClaims).toBe(true)
    const suffix = await parseCodexUsageFile(file, () => null, {
      legacySourceSkipBytes: Buffer.byteLength(prefix.replace('"id":"s"', '"id":"copy"'))
    })
    expect(suffix.sessions[0].totalInputTokens).toBe(30)
    expect(suffix.parseResumeState).toBeNull()
    const claims: string[] = []
    await writeFile(file, prefix + records + 'x'.repeat(8 * 1024 * 1024 + 1))
    await expect(
      parseCodexUsageFile(file, () => null, { commitEventKey: (key) => claims.push(key) })
    ).rejects.toThrow('limit')
    expect(claims).toEqual([])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
