import { describe, expect, it } from 'vitest'
import { agentSessionCanCompact } from '../../../shared/agent-session/capabilities/agent-session-capabilities'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../antigravity/antigravity-acp-launch-spec'
import {
  ANTIGRAVITY_ACP_DIALECT,
  ANTIGRAVITY_AGY_TAVRO_HOME_DIALECT
} from '../acp-dialects/antigravity-dialect'
import type { SessionUpdate } from '../generated/acp-protocol.generated'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import { acpStructuredAgentDefinition } from '../session/acp-structured-agent-definitions'
import { AcpTimelineTranslator } from './acp-timeline-translator'

const SESSION = 'compaction-session'
const text = (value: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: value }
})
const report = (compactionId: string, status: string): SessionUpdate => ({
  sessionUpdate: 'compaction_update',
  compactionId,
  status
})

function compact(updates: SessionUpdate[], stopReason = 'end_turn', cancelled = false) {
  const lane = new AcpTimelineTranslator({ sessionId: SESSION, dialect: ANTIGRAVITY_ACP_DIALECT })
  lane.openPrompt('previous', 1)
  lane.notification(
    'session/update',
    {
      sessionId: SESSION,
      update: { sessionUpdate: 'usage_update', size: 200000, used: 190000 }
    },
    2
  )
  lane.promptResult('previous', { stopReason: 'end_turn' }, 3)
  lane.openPrompt('compact-1', 4, 'compact:1')
  const events = updates.flatMap((update) =>
    lane.notification(
      'session/update',
      {
        sessionId: SESSION,
        update
      },
      5
    )
  )
  events.push(...lane.promptResult('compact-1', { stopReason }, 6, cancelled))
  return {
    frames: events.filter((event) => event.type === 'provider.frame'),
    endings: events.filter((event) => event.type === 'turn.end'),
    usage: events
      .filter((event) => event.type === 'context.usage')
      .map((event) => event.usage.used),
    rows: events.flatMap((event) => (event.type === 'item.close' ? [event.body] : []))
  }
}

describe('Antigravity compaction evidence', () => {
  it('accepts a silent end_turn with fresh usage or summary, without leaking the summary', () => {
    for (const update of [
      { sessionUpdate: 'usage_update', size: 200000, used: 190000 },
      {
        sessionUpdate: 'compaction_summary_chunk',
        compactionId: 'current',
        content: { type: 'text', text: 'private summary' }
      }
    ] satisfies SessionUpdate[]) {
      const result = compact([update])
      expect(result.frames).toEqual([])
      expect(result.endings).toEqual([expect.objectContaining({ outcome: 'success' })])
      expect(result.rows).toEqual([
        { kind: 'status', presentation: 'compaction', text: 'Context compacted' }
      ])
    }
  })

  it('does not let usage mask failures, unfinished reports, or Stop', () => {
    const usage: SessionUpdate = { sessionUpdate: 'usage_update', size: 200000, used: 190000 }
    const failed = compact([usage, report('current', 'failed')])
    expect(failed.endings[0]?.outcome).toBe('failure')
    expect(failed.rows[0]).toMatchObject({ tone: 'error', failure: { kind: 'compactionFailed' } })
    for (const update of [
      report('current', 'in_progress'),
      report('stale', 'completed'),
      text('Compaction failed: unavailable')
    ]) {
      expect(compact([usage, update]).endings[0]?.outcome).toBe('failure')
    }
    expect(compact([usage], 'error').endings[0]?.outcome).toBe('failure')
    expect(compact([usage], 'end_turn', true).endings[0]?.outcome).toBe('cancellation')
  })

  it.each([
    '',
    'Done.',
    'The marker is Conversation compacted',
    'Conversation compacted\nA subsequent answer',
    'Compaction failed: unavailable'
  ])('does not infer success or alter usage from an unconfirmed reply: %j', (reply) => {
    const result = compact([text(reply)])
    expect(result.endings).toEqual([expect.objectContaining({ outcome: 'failure' })])
    expect(result.rows).toEqual([
      expect.objectContaining({
        failure: expect.objectContaining({ kind: 'compactionUnconfirmed' })
      })
    ])
    expect(result.usage).toEqual([])
  })

  it('recognizes only a full success marker, including split chunks, on both agy homes', () => {
    for (const dialect of [ANTIGRAVITY_ACP_DIALECT, ANTIGRAVITY_AGY_TAVRO_HOME_DIALECT]) {
      expect(dialect.compactionReply?.('Conversation compacted')).toEqual({ outcome: 'success' })
    }
    const result = compact([text('Conversation '), text('compacted')])
    expect(result.endings).toEqual([expect.objectContaining({ outcome: 'success' })])
    expect(result.rows).toEqual([expect.objectContaining({ presentation: 'compaction' })])
    expect(result.usage).toEqual([{ kind: 'unknown', capturedAt: 6 }])
  })

  it('preserves skip and cancellation without claiming a compaction or new usage', () => {
    const skip = compact([text('Nothing to compact yet.')])
    expect(skip.rows).toEqual([expect.objectContaining({ presentation: 'compaction-skipped' })])
    expect(skip.endings).toEqual([expect.objectContaining({ outcome: 'success' })])
    expect(skip.usage).toEqual([])
    const cancel = compact([text('Compaction cancelled. Conversation was not compacted.')])
    expect(cancel.rows).toEqual([])
    expect(cancel.endings).toEqual([expect.objectContaining({ outcome: 'cancellation' })])
    expect(cancel.usage).toEqual([])
  })

  it('requires a matching started/completed event pair and rejects stale or unfinished reports', () => {
    const success = compact([report('current', 'in_progress'), report('current', 'completed')])
    expect(success.endings).toEqual([expect.objectContaining({ outcome: 'success' })])
    expect(success.usage).toEqual([{ kind: 'unknown', capturedAt: 6 }])
    for (const updates of [
      [report('stale', 'completed')],
      [report('current', 'in_progress')],
      [report('current', 'in_progress'), report('stale', 'completed')],
      [report('current', 'in_progress'), report('current', 'unexpected')]
    ]) {
      const unknown = compact(updates)
      expect(unknown.endings).toEqual([expect.objectContaining({ outcome: 'failure' })])
      expect(unknown.usage).toEqual([])
    }
  })

  it('never lets markers override failure, cancellation, or a requested Stop', () => {
    for (const marker of ['Conversation compacted', 'Nothing to compact yet.']) {
      const failed = compact([
        report('current', 'in_progress'),
        report('current', 'failed'),
        text(marker)
      ])
      expect(failed.endings).toEqual([expect.objectContaining({ outcome: 'failure' })])
      expect(failed.usage).toEqual([])
      const cancelled = compact([
        report('current', 'in_progress'),
        report('current', 'cancelled'),
        text(marker)
      ])
      expect(cancelled.endings).toEqual([expect.objectContaining({ outcome: 'cancellation' })])
      expect(cancelled.usage).toEqual([])
      const stopped = compact([text(marker)], 'end_turn', true)
      expect(stopped.endings).toEqual([expect.objectContaining({ outcome: 'cancellation' })])
      expect(stopped.usage).toEqual([])
    }
    expect(compact([text('Conversation compacted')], 'max_tokens').endings).toEqual([
      expect.objectContaining({ outcome: 'failure' })
    ])
  })

  it('retains the provider usage report instead of inventing a reduced count', () => {
    const result = compact([
      { sessionUpdate: 'usage_update', size: 200000, used: 17000 },
      text('Conversation compacted')
    ])
    expect(result.usage).toEqual([
      expect.objectContaining({
        kind: 'estimate',
        usage: expect.objectContaining({ inputTokens: 17000 })
      })
    ])
  })
})

it('enables AGY compaction only from the current options command report and revokes it on replacement', () => {
  const capabilities = acpStructuredAgentDefinition(ANTIGRAVITY_LAUNCH_SPEC).capabilities
  expect(capabilities.compact).toBe(false)
  expect(capabilities.compactInstructions).toBe(false)
  const options = new AcpStructuredOptions(ANTIGRAVITY_ACP_DIALECT)
  const allowed = () => agentSessionCanCompact(capabilities, options.readCommands())
  expect(allowed()).toBe(false)
  options.adoptCommands([{ name: 'compact-other', description: '' }])
  expect(allowed()).toBe(false)
  options.adoptCommands([{ name: 'compact', description: 'Compact the conversation' }])
  expect(allowed()).toBe(true)
  options.adoptCommands([])
  expect(allowed()).toBe(false)
  expect(agentSessionCanCompact(capabilities, new AcpStructuredOptions().readCommands())).toBe(
    false
  )
  expect(agentSessionCanCompact({ compact: false }, [{ name: 'compact', kind: 'command' }])).toBe(
    false
  )
  expect(agentSessionCanCompact(capabilities, [{ name: 'compact', kind: 'skill' }])).toBe(false)
})
