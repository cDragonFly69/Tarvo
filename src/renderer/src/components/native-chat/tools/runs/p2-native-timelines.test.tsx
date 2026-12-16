// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { agentRuntimeIds } from '../../../../../../shared/native-chat/agent-runtime'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'
import { runtimeTimelines } from './runtime-timelines'

afterEach(cleanup)

describe('P2 native timeline registry, renderers, and generic fallback boundary', () => {
  it('registers 11 distinct native Timeline components across all 11 dedicated runtimes while keeping generic non-native', () => {
    const nativeIds = agentRuntimeIds.filter((id) => id !== 'generic')
    const components = new Set(nativeIds.map((id) => runtimeTimelines[id].Timeline))
    expect(components.size).toBe(11)
    expect(components.has(null)).toBe(false)
    for (const id of nativeIds) {
      expect(runtimeTimelines[id].native).toBe(true)
    }
    expect(runtimeTimelines.generic.native).toBe(false)
    expect(runtimeTimelines.generic.Timeline).toBeNull()
  })

  it.each([
    ['cursor', 'cursor', '[data-cursor-steps="1"]'],
    ['copilot', 'github-copilot', '[data-copilot-steps="1"]'],
    ['grok', 'grok-build', '[data-grok-steps="1"]']
  ] as const)(
    'renders independent native timeline for %s -> %s',
    (agent, expectedRuntime, stepSelector) => {
      const blocks: NativeChatBlock[] = [
        {
          type: 'tool-call',
          callId: '1',
          name: 'bash',
          input: { command: 'echo test' },
          state: 'failed',
          exitCode: 1
        },
        { type: 'tool-result', callId: '1', isError: true, output: 'p2-error' }
      ]

      const { container } = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatToolRun
            blocks={blocks}
            activeTurnIsWorking={false}
            trailing={false}
            expandSignal={true}
          />
        </NativeChatAgentContext>
      )

      expect(container.querySelector(`[data-native-timeline="${expectedRuntime}"]`)).not.toBeNull()
      expect(container.querySelector(stepSelector)).not.toBeNull()
      expect(container.textContent).toContain('p2-error')
    }
  )

  it.each(['omp', 'devin', 'muse', 'zcode'])(
    'falls back to generic non-native path for %s',
    (agent) => {
      const blocks: NativeChatBlock[] = [
        {
          type: 'tool-call',
          callId: '1',
          name: 'Read',
          input: { file_path: 'a.ts' },
          state: 'completed'
        },
        { type: 'tool-result', callId: '1', output: 'ok' }
      ]

      const { container } = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatToolRun
            blocks={blocks}
            activeTurnIsWorking={false}
            trailing={false}
            expandSignal={false}
          />
        </NativeChatAgentContext>
      )

      expect(container.querySelector('[data-agent-runtime="generic"]')).not.toBeNull()
      expect(container.querySelector('[data-native-timeline]')).toBeNull()
    }
  )
})
