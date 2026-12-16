import { describe, expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatToolCallBlock } from '../native-chat-types'
import { GeminiCliAdapter, GeminiCliRuntime, classifyGeminiCliStep } from './gemini-cli-activity'
import { HermesAdapter, HermesRuntime, classifyHermesStep } from './hermes-activity'
import { OpenCodeAdapter, OpenCodeRuntime, classifyOpenCodeStep } from './opencode-activity'
import { PiAdapter, PiRuntime, classifyPiTool } from './pi-activity'
import { runtimeActivities } from './runtime-activity'

function call(
  callId: string,
  name: string,
  extra?: Partial<NativeChatToolCallBlock>
): NativeChatToolCallBlock {
  return { type: 'tool-call', name, callId, input: {}, state: 'running', ...extra }
}

describe('P1-B independent runtime adapters', () => {
  it('maps Gemini CLI tools cleanly and stays strictly decoupled from Antigravity', () => {
    expect(GeminiCliRuntime.matches('gemini')).toBe(true)
    expect(GeminiCliRuntime.matches('gemini-cli')).toBe(true)
    expect(GeminiCliRuntime.matches('antigravity')).toBe(false)

    const blocks: NativeChatBlock[] = [
      call('1', 'google_web_search'),
      { type: 'tool-result', callId: '1', output: 'results' },
      call('2', 'run_shell_command', { exitCode: 1 }),
      { type: 'tool-result', callId: '2', isError: true, output: 'Permission denied' },
      call('3', 'save_memory'),
      call('4', 'write_todos')
    ]
    const live = runtimeActivities(GeminiCliAdapter, blocks, true)
    expect(live.map((row) => [classifyGeminiCliStep(row), row.state])).toEqual([
      ['google-search', 'completed'],
      ['shell', 'failed'],
      ['memory', 'running'],
      ['todo', 'running']
    ])
    expect(live[1]?.exitCode).toBe(1)
    expect(runtimeActivities(GeminiCliAdapter, blocks, false).at(-1)?.state).toBe('unknown')
  })

  it('maps OpenCode child sessions, bash, edits, and settles orphans on replay', () => {
    expect(OpenCodeRuntime.matches('opencode')).toBe(true)
    expect(OpenCodeRuntime.matches('opencode2')).toBe(true)

    const blocks: NativeChatBlock[] = [
      call('1', 'task'),
      { type: 'tool-result', callId: '1', output: 'child done' },
      call('2', 'bash', { exitCode: 127 }),
      { type: 'tool-result', callId: '2', isError: true, output: 'not found' },
      call('3', 'todowrite')
    ]
    const live = runtimeActivities(OpenCodeAdapter, blocks, true)
    expect(live.map((row) => [classifyOpenCodeStep(row), row.state])).toEqual([
      ['child-session', 'completed'],
      ['bash', 'failed'],
      ['todo', 'running']
    ])
    expect(runtimeActivities(OpenCodeAdapter, blocks, false).at(-1)?.state).toBe('unknown')
  })

  it('maps Hermes terminal, patch, delegate, and compress steps and settles orphans on replay', () => {
    expect(HermesRuntime.matches('hermes')).toBe(true)

    const blocks: NativeChatBlock[] = [
      call('1', 'terminal', { exitCode: 0 }),
      { type: 'tool-result', callId: '1', output: 'ok' },
      call('2', 'compress'),
      { type: 'tool-result', callId: '2', output: 'compressed' },
      call('3', 'delegate_task')
    ]
    const live = runtimeActivities(HermesAdapter, blocks, true)
    expect(live.map((row) => [classifyHermesStep(row), row.state])).toEqual([
      ['terminal', 'completed'],
      ['compress', 'completed'],
      ['delegate', 'running']
    ])
    expect(runtimeActivities(HermesAdapter, blocks, false).at(-1)?.state).toBe('unknown')
  })

  it('maps Pi core tools (read/edit/write/bash) and custom extensions and settles orphans on replay', () => {
    expect(PiRuntime.matches('pi')).toBe(true)

    const blocks: NativeChatBlock[] = [
      call('1', 'read'),
      { type: 'tool-result', callId: '1', output: 'content' },
      call('2', 'edit'),
      { type: 'tool-result', callId: '2', output: 'patched' },
      call('3', 'bash', { exitCode: 2 }),
      { type: 'tool-result', callId: '3', isError: true, output: 'failed' },
      call('4', 'custom_ext_tool')
    ]
    const live = runtimeActivities(PiAdapter, blocks, true)
    expect(live.map((row) => [classifyPiTool(row), row.state])).toEqual([
      ['read', 'completed'],
      ['edit', 'completed'],
      ['bash', 'failed'],
      ['extension', 'running']
    ])
    expect(runtimeActivities(PiAdapter, blocks, false).at(-1)?.state).toBe('unknown')
  })
})
