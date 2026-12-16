import { expect, it } from 'vitest'
import {
  AGENT_RUNTIME_CAPABILITY_DECLARATIONS,
  AGENT_TIMELINE_CAPABILITY_KEYS,
  agentRuntimeId,
  agentRuntimeIds
} from '../agent-runtime'
import {
  claudeActivity,
  codexActivity,
  runtimeActivities,
  runtimeActivityProjection
} from './runtime-activity'
import type { NativeChatBlock, NativeChatToolCallBlock } from '../native-chat-types'

function call(
  callId: string,
  name: string,
  extra?: Partial<NativeChatToolCallBlock>
): NativeChatToolCallBlock {
  return { type: 'tool-call', name, callId, input: {}, state: 'running', ...extra }
}

it('resolves all 12 runtime ids and aliases deterministically without guessing unknown values', () => {
  for (const id of agentRuntimeIds) {
    expect(agentRuntimeId(id)).toBe(id)
    expect(AGENT_RUNTIME_CAPABILITY_DECLARATIONS[id].runtimeId).toBe(id)
    expect(Object.keys(AGENT_RUNTIME_CAPABILITY_DECLARATIONS[id].capabilities).sort()).toEqual(
      [...AGENT_TIMELINE_CAPABILITY_KEYS].sort()
    )
  }
  expect(agentRuntimeId('claude')).toBe('claude-code')
  expect(agentRuntimeId('claude-agent-teams')).toBe('claude-code')
  expect(agentRuntimeId('gemini')).toBe('gemini-cli')
  expect(agentRuntimeId(' DSH ')).toBe('deepseek-harness')
  expect(agentRuntimeId('opencode2')).toBe('opencode')
  expect(agentRuntimeId('copilot')).toBe('github-copilot')
  expect(agentRuntimeId('grok')).toBe('grok-build')
  expect(agentRuntimeId('gpt-5')).toBe('generic')
  expect(agentRuntimeId(undefined)).toBe('generic')

  // All 11 dedicated runtimes are native; generic fallback stays explicitly non-native.
  const nativeRuntimes = agentRuntimeIds.filter(
    (id) => AGENT_RUNTIME_CAPABILITY_DECLARATIONS[id].nativeRendererImplemented
  )
  expect(nativeRuntimes).toEqual([
    'codex',
    'claude-code',
    'antigravity',
    'gemini-cli',
    'deepseek-harness',
    'opencode',
    'hermes',
    'pi',
    'cursor',
    'github-copilot',
    'grok-build'
  ])
})

it('folds only completed contiguous Codex exploration, keeps exitCode/errorPreview, and never revives an orphan on replay', () => {
  const blocks: NativeChatBlock[] = [
    call('1', 'read', { input: { path: 'src/a.ts' } }),
    call('2', 'search', { input: { query: 'runtime' } }),
    { type: 'tool-result', callId: '2', output: 'paths' },
    { type: 'tool-result', callId: '1', output: 'text' },
    { ...call('3', 'shell', { exitCode: 127 }), state: 'failed', endedAs: 'interrupted' },
    call('4', 'spawn_agent'),
    {
      type: 'tool-result',
      callId: '4',
      isError: true,
      output: '\n  subagent failed: timeout\nstack'
    },
    call('5', 'read')
  ]
  const replay = runtimeActivities(codexActivity, blocks, false)
  expect(replay.map(({ kind, state, count }) => [kind, state, count])).toEqual([
    ['exploration', 'completed', 2],
    ['command', 'interrupted', 1],
    ['agent', 'failed', 1],
    ['exploration', 'unknown', 1]
  ])
  expect(replay[0]?.foldedCalls?.map((c) => c.callId)).toEqual(['1', '2'])
  expect(replay[1]?.exitCode).toBe(127)
  expect(replay[2]?.errorPreview).toBe('subagent failed: timeout')
  expect(runtimeActivities(codexActivity, blocks, true).at(-1)?.state).toBe('running')
})

it('keeps pending Claude parallel tool_use visible with overflow count and surfaces matched errors on replay', () => {
  const blocks: NativeChatBlock[] = [
    call('a', 'Agent'),
    call('b', 'Bash'),
    { type: 'tool-result', callId: 'b', isError: true, output: 'command exited with 1\ndetails' },
    call('c', 'Read'),
    call('d', 'Grep'),
    call('e', 'Edit')
  ]
  const liveProjection = runtimeActivityProjection(claudeActivity, blocks, true)
  expect(liveProjection.rows).toMatchObject([
    { kind: 'agent', call: { callId: 'a' }, state: 'running' },
    { kind: 'tool_use', call: { callId: 'c' }, state: 'running' },
    { kind: 'tool_use', call: { callId: 'd' }, state: 'running' }
  ])
  expect(liveProjection.hiddenRunningCount).toBe(1)
  expect(liveProjection.failedCount).toBe(1)

  const replayProjection = runtimeActivityProjection(claudeActivity, blocks, false)
  expect(replayProjection.rows).toMatchObject([
    {
      kind: 'command',
      call: { callId: 'b' },
      state: 'failed',
      errorPreview: 'command exited with 1'
    }
  ])
  expect(replayProjection.hiddenRunningCount).toBe(0)
})
