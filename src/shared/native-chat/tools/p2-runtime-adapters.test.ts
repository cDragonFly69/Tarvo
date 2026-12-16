import { describe, expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatToolCallBlock } from '../native-chat-types'
import { CursorAdapter, CursorRuntime, classifyCursorStep } from './cursor-activity'
import {
  TAVRO_GENERIC_FALLBACK_AGENTS,
  isExplicitGenericFallbackAgent
} from './generic-fallback-catalog'
import {
  GitHubCopilotAdapter,
  GitHubCopilotRuntime,
  classifyGitHubCopilotStep
} from './github-copilot-activity'
import { GrokBuildAdapter, GrokBuildRuntime, classifyGrokBuildStep } from './grok-build-activity'
import { runtimeActivities } from './runtime-activity'

function call(
  callId: string,
  name: string,
  extra?: Partial<NativeChatToolCallBlock>
): NativeChatToolCallBlock {
  return { type: 'tool-call', name, callId, input: {}, state: 'running', ...extra }
}

describe('P2 independent runtime adapters and generic fallback boundary', () => {
  it('maps Cursor plan, todo, task, image, edit, and shell calls and settles orphans on replay', () => {
    expect(CursorRuntime.matches('cursor')).toBe(true)
    expect(CursorRuntime.matches('claude')).toBe(false)

    const blocks: NativeChatBlock[] = [
      call('1', 'cursor/create_plan'),
      { type: 'tool-result', callId: '1', output: 'plan' },
      call('2', 'cursor/update_todos'),
      { type: 'tool-result', callId: '2', output: 'ok' },
      call('3', 'cursor/task'),
      { type: 'tool-result', callId: '3', output: 'done' },
      call('4', 'cursor/generate_image'),
      { type: 'tool-result', callId: '4', output: 'img' },
      call('5', 'edit_file'),
      call('6', 'run_terminal_cmd', { exitCode: 1 }),
      { type: 'tool-result', callId: '6', isError: true, output: 'failed' }
    ]

    const live = runtimeActivities(CursorAdapter, blocks, true)
    expect(live.map((row) => [classifyCursorStep(row), row.state])).toEqual([
      ['plan', 'completed'],
      ['todo', 'completed'],
      ['task', 'completed'],
      ['image', 'completed'],
      ['edit', 'running'],
      ['shell', 'failed']
    ])
    expect(runtimeActivities(CursorAdapter, blocks, false)[4]?.state).toBe('unknown')
  })

  it('maps GitHub Copilot shell, view, edit, and github-mcp calls and settles orphans on replay', () => {
    expect(GitHubCopilotRuntime.matches('copilot')).toBe(true)
    expect(GitHubCopilotRuntime.matches('github-copilot')).toBe(true)

    const blocks: NativeChatBlock[] = [
      call('1', 'view'),
      { type: 'tool-result', callId: '1', output: 'src' },
      call('2', 'github-mcp:list_issues'),
      { type: 'tool-result', callId: '2', output: '[]' },
      call('3', 'bash', { exitCode: 127 }),
      { type: 'tool-result', callId: '3', isError: true, output: 'cmd not found' },
      call('4', 'edit')
    ]

    const live = runtimeActivities(GitHubCopilotAdapter, blocks, true)
    expect(live.map((row) => [classifyGitHubCopilotStep(row), row.state])).toEqual([
      ['view', 'completed'],
      ['github-mcp', 'completed'],
      ['shell', 'failed'],
      ['edit', 'running']
    ])
    expect(runtimeActivities(GitHubCopilotAdapter, blocks, false).at(-1)?.state).toBe('unknown')
  })

  it('maps Grok Build x_search, goal, subagent, and shell calls and settles orphans on replay', () => {
    expect(GrokBuildRuntime.matches('grok')).toBe(true)
    expect(GrokBuildRuntime.matches('grok-build')).toBe(true)

    const blocks: NativeChatBlock[] = [
      call('1', 'x_search'),
      { type: 'tool-result', callId: '1', output: 'posts' },
      call('2', 'update_goal'),
      { type: 'tool-result', callId: '2', output: 'updated' },
      call('3', 'subagent'),
      { type: 'tool-result', callId: '3', isError: true, output: 'HookDenied' },
      call('4', 'shell')
    ]

    const live = runtimeActivities(GrokBuildAdapter, blocks, true)
    expect(live.map((row) => [classifyGrokBuildStep(row), row.state])).toEqual([
      ['web-x-search', 'completed'],
      ['goal', 'completed'],
      ['subagent', 'failed'],
      ['shell', 'running']
    ])
    expect(runtimeActivities(GrokBuildAdapter, blocks, false).at(-1)?.state).toBe('unknown')
  })

  it('routes all other Tavro registered agents transparently to generic fallback', () => {
    expect(TAVRO_GENERIC_FALLBACK_AGENTS.length).toBeGreaterThanOrEqual(20)
    for (const entry of TAVRO_GENERIC_FALLBACK_AGENTS) {
      expect(isExplicitGenericFallbackAgent(entry.agentId)).toBe(true)
    }
  })
})
