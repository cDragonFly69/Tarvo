import { describe, expect, it } from 'vitest'
import type {
  NativeChatBlock,
  NativeChatSubagentGroupBlock,
  NativeChatToolCallBlock
} from '../native-chat-types'
import { AntigravityAdapter, AntigravityRuntime } from './antigravity-activity'
import { extractAntigravityTimelineModel } from './antigravity-timeline-model'
import {
  DeepSeekHarnessAdapter,
  DeepSeekHarnessRuntime,
  classifyDeepSeekHarnessStep
} from './deepseek-harness-activity'
import { runtimeActivities, runtimeActivityProjection } from './runtime-activity'

function call(
  callId: string,
  name: string,
  extra?: Partial<NativeChatToolCallBlock>
): NativeChatToolCallBlock {
  return { type: 'tool-call', name, callId, input: {}, state: 'running', ...extra }
}

describe('DeepSeek Harness native activity adapter', () => {
  it('matches only deepseek-harness/dsh runtimes and preserves sequential step categories and replay settlement', () => {
    expect(DeepSeekHarnessRuntime.matches('dsh')).toBe(true)
    expect(DeepSeekHarnessRuntime.matches('deepseek-harness')).toBe(true)
    expect(DeepSeekHarnessRuntime.matches('codex')).toBe(false)
    expect(DeepSeekHarnessRuntime.matches('deepseek-r1')).toBe(false)

    const blocks: NativeChatBlock[] = [
      call('1', 'read_file', { input: { path: 'src/app.ts' } }),
      { type: 'tool-result', callId: '1', output: 'file content' },
      call('2', 'edit_file', { input: { path: 'src/app.ts' } }),
      { type: 'tool-result', callId: '2', output: 'ok' },
      call('3', 'execute', { exitCode: 2, input: { command: 'pnpm test' } }),
      { type: 'tool-result', callId: '3', isError: true, output: 'Assertion failed\nstack' },
      call('4', 'plugin:search', { input: { query: 'dsh' } }),
      { type: 'tool-result', callId: '4', output: 'hits' },
      call('5', 'context_compact'),
      { type: 'tool-result', callId: '5', output: 'Compacted' },
      call('6', 'spawn_agent')
    ]

    const live = runtimeActivityProjection(DeepSeekHarnessAdapter, blocks, true)
    expect(live.rows.map((row) => [classifyDeepSeekHarnessStep(row), row.state])).toEqual([
      ['exploration', 'completed'],
      ['file-change', 'completed'],
      ['command', 'failed'],
      ['plugin', 'completed'],
      ['compaction', 'completed'],
      ['subagent', 'running']
    ])
    expect(live.rows[2]?.exitCode).toBe(2)
    expect(live.rows[2]?.errorPreview).toBe('Assertion failed')

    // History replay must settle orphaned running calls to unknown without dropping steps.
    const replay = runtimeActivities(DeepSeekHarnessAdapter, blocks, false)
    expect(replay).toHaveLength(6)
    expect(replay.at(-1)?.state).toBe('unknown')
  })
})

describe('Google Antigravity native activity adapter', () => {
  it('never fabricates phases, tasks, artifacts, browser steps, or subagents when blocks are empty', () => {
    expect(AntigravityRuntime.matches('antigravity')).toBe(true)
    expect(AntigravityRuntime.matches('gemini')).toBe(false)
    expect(AntigravityRuntime.matches('gemini-cli')).toBe(false)

    const emptyModel = extractAntigravityTimelineModel([], [], true)
    expect(emptyModel.currentPhase).toBeNull()
    expect(emptyModel.phaseTrail).toEqual([])
    expect(emptyModel.tasks).toEqual([])
    expect(emptyModel.artifacts).toEqual([])
    expect(emptyModel.browserSteps).toEqual([])
    expect(emptyModel.subagents).toEqual([])
  })

  it('extracts real phases, tasks, artifacts, browser activity, and subagents, settling orphans on replay', () => {
    const blocks: NativeChatBlock[] = [
      call('t1', 'update_steps', {
        input: {
          steps: [
            { title: 'Inspect runtime', status: 'done' },
            { title: 'Implement renderer', status: 'in_progress', depth: 1 }
          ]
        }
      }),
      { type: 'tool-result', callId: 't1', output: 'OK' },
      call('a1', 'write_file', {
        input: {
          Path: '/Users/dev/.gemini/antigravity/brain/conv-1/implementation_plan.md',
          ArtifactMetadata: { Summary: 'Plan for P1-A', UserFacing: true, RequestFeedback: true }
        }
      }),
      { type: 'tool-result', callId: 'a1', output: 'Created' },
      call('e1', 'edit_file', { input: { Path: 'src/index.ts' } }),
      {
        type: 'tool-result',
        callId: 'e1',
        output: 'Edited',
        editPatch: {
          filePath: 'src/index.ts',
          hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines: ['+const a = 1'] }]
        }
      },
      call('b1', 'browser_navigate', { input: { url: 'http://localhost:3000' } }),
      { type: 'tool-result', callId: 'b1', output: 'Saved screenshot.png' },
      call('s1', 'invoke_subagent', { input: { Role: 'Verifier' } })
    ]
    const subagentGroups: NativeChatSubagentGroupBlock[] = [
      {
        type: 'subagent-group',
        groupId: 'g1',
        agents: [{ id: 'sub-1', label: 'Codebase Scout', state: 'working' }]
      }
    ]

    const liveRows = runtimeActivities(AntigravityAdapter, blocks, true)
    const liveModel = extractAntigravityTimelineModel(blocks, liveRows, true, subagentGroups)
    expect(liveModel.phaseTrail).toEqual(['planning', 'executing', 'verifying'])
    expect(liveModel.currentPhase).toBe('verifying')
    expect(liveModel.tasks).toEqual([
      { id: 'task:0', title: 'Inspect runtime', status: 'done', depth: 0 },
      { id: 'task:1', title: 'Implement renderer', status: 'in_progress', depth: 1 }
    ])
    expect(liveModel.artifacts.map((a) => [a.kind, a.title, a.hunkCount])).toEqual([
      ['implementation-plan', 'implementation_plan.md', undefined],
      ['code-diff', 'index.ts', 1]
    ])
    expect(liveModel.browserSteps).toMatchObject([
      { action: 'browser_navigate', url: 'http://localhost:3000', hasScreenshot: true }
    ])
    expect(liveModel.subagents.map((s) => [s.label, s.state])).toEqual([
      ['Codebase Scout', 'working'],
      ['Verifier', 'running']
    ])

    const replayRows = runtimeActivities(AntigravityAdapter, blocks, false)
    const replayModel = extractAntigravityTimelineModel(blocks, replayRows, false, subagentGroups)
    // Orphaned running call settles to unknown, so replay must not claim completed.
    expect(replayModel.terminalStatus).toBeNull()
    expect(replayModel.currentPhase).toBe('verifying')
    expect(replayModel.subagents.find((s) => s.label === 'Verifier')?.state).toBe('unknown')
  })

  it('never appends completed phase when an Antigravity turn ends failed or interrupted', () => {
    const failedBlocks: NativeChatBlock[] = [
      call('1', 'read_file', { input: { path: 'src/a.ts' } }),
      { type: 'tool-result', callId: '1', output: 'ok' },
      call('2', 'execute', { input: { command: 'pnpm test' }, exitCode: 1 }),
      { type: 'tool-result', callId: '2', isError: true, output: 'Test failed' }
    ]
    const failedRows = runtimeActivities(AntigravityAdapter, failedBlocks, false)
    const failedModel = extractAntigravityTimelineModel(failedBlocks, failedRows, false)
    expect(failedModel.terminalStatus).toBe('failed')
    expect(failedModel.currentPhase).toBe('verifying')
    expect(failedModel.phaseTrail).toEqual(['researching', 'verifying'])

    const interruptedBlocks: NativeChatBlock[] = [
      call('1', 'edit_file', {
        input: { path: 'src/a.ts' },
        state: 'failed',
        endedAs: 'interrupted'
      })
    ]
    const interruptedRows = runtimeActivities(AntigravityAdapter, interruptedBlocks, false)
    const interruptedModel = extractAntigravityTimelineModel(
      interruptedBlocks,
      interruptedRows,
      false
    )
    expect(interruptedModel.terminalStatus).toBe('interrupted')
    expect(interruptedModel.currentPhase).toBe('executing')
    expect(interruptedModel.phaseTrail).toEqual(['executing'])
  })
})
