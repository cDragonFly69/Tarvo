// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'
import { runtimeTimelines } from './runtime-timelines'

afterEach(cleanup)

describe('P1-B native timeline registry and renderers', () => {
  it('registers 4 distinct native renderers for gemini-cli, opencode, hermes, and pi', () => {
    const p1b = ['gemini-cli', 'opencode', 'hermes', 'pi'] as const
    const timelines = new Set(p1b.map((id) => runtimeTimelines[id].Timeline))
    expect(timelines.size).toBe(4)
    for (const id of p1b) {
      expect(runtimeTimelines[id].native).toBe(true)
      expect(runtimeTimelines[id].Timeline).not.toBe(runtimeTimelines.antigravity.Timeline)
      expect(runtimeTimelines[id].Timeline).not.toBe(runtimeTimelines.codex.Timeline)
      expect(runtimeTimelines[id].Timeline).not.toBe(runtimeTimelines['claude-code'].Timeline)
    }
  })

  it.each([
    ['gemini', 'gemini-cli', '[data-gemini-cli-steps="1"]'],
    ['opencode', 'opencode', '[data-opencode-steps="1"]'],
    ['hermes', 'hermes', '[data-hermes-steps="1"]'],
    ['pi', 'pi', '[data-pi-steps="1"]']
  ] as const)(
    'renders independent native timeline for %s -> %s',
    (agent, expectedRuntime, stepSelector) => {
      const blocks: NativeChatBlock[] = [
        {
          type: 'tool-call',
          callId: '1',
          name: 'bash',
          input: { command: 'echo hi' },
          state: 'failed',
          exitCode: 1
        },
        { type: 'tool-result', callId: '1', isError: true, output: 'boom' }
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
      expect(container.textContent).toContain('boom')
    }
  )
})
