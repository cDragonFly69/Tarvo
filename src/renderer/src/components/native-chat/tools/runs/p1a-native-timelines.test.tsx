// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'
import { runtimeTimelines } from './runtime-timelines'

afterEach(cleanup)

describe('P1-A native timeline registry and renderers', () => {
  it('registers independent native slots for deepseek-harness and antigravity without sharing gemini-cli renderer', () => {
    expect(runtimeTimelines['deepseek-harness'].native).toBe(true)
    expect(runtimeTimelines.antigravity.native).toBe(true)
    expect(runtimeTimelines.antigravity.Timeline).not.toBe(runtimeTimelines['gemini-cli'].Timeline)
    expect(runtimeTimelines['deepseek-harness'].Timeline).not.toBe(runtimeTimelines.codex.Timeline)
    expect(runtimeTimelines['deepseek-harness'].Timeline).not.toBe(
      runtimeTimelines['claude-code'].Timeline
    )
    expect(runtimeTimelines.antigravity.Timeline).not.toBe(
      runtimeTimelines['deepseek-harness'].Timeline
    )
  })

  it('renders DeepSeek Harness native timeline with sequential step categories and failure exit code', () => {
    const blocks: NativeChatBlock[] = [
      {
        type: 'tool-call',
        callId: '1',
        name: 'read_file',
        input: { path: 'src/a.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: '1', output: 'ok' },
      {
        type: 'tool-call',
        callId: '2',
        name: 'execute',
        input: { command: 'pnpm test' },
        state: 'failed',
        exitCode: 1
      },
      { type: 'tool-result', callId: '2', isError: true, output: 'Test failed' }
    ]

    const { container } = render(
      <NativeChatAgentContext value="dsh">
        <NativeChatToolRun
          blocks={blocks}
          activeTurnIsWorking={false}
          trailing={false}
          expandSignal={true}
        />
      </NativeChatAgentContext>
    )

    expect(container.querySelector('[data-native-timeline="deepseek-harness"]')).not.toBeNull()
    expect(container.querySelector('[data-dsh-step-list="2"]')).not.toBeNull()
    expect(container.querySelector('[data-dsh-error]')).not.toBeNull()
    expect(container.textContent).toContain('exit 1')
  })

  it('renders Antigravity native timeline with phase badge, tasks, expandable artifacts, browser agent, and subagents', () => {
    const blocks: NativeChatBlock[] = [
      {
        type: 'tool-call',
        callId: 't1',
        name: 'update_steps',
        input: { steps: [{ title: 'Verify UI', status: 'done' }] },
        state: 'completed'
      },
      { type: 'tool-result', callId: 't1', output: 'OK' },
      {
        type: 'tool-call',
        callId: 'a1',
        name: 'write_file',
        input: {
          Path: '/tmp/brain/walkthrough.md',
          ArtifactMetadata: {
            Summary: 'Walkthrough summary',
            UserFacing: true,
            RequestFeedback: false
          }
        },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'a1', output: 'Created' },
      {
        type: 'tool-call',
        callId: 'b1',
        name: 'browser_navigate',
        input: { url: 'http://localhost:5173' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 'b1', output: 'Captured screenshot.png' },
      {
        type: 'tool-call',
        callId: 's1',
        name: 'invoke_subagent',
        input: { Role: 'Auditor' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 's1', output: 'Done' }
    ]

    const { container } = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatToolRun
          blocks={blocks}
          activeTurnIsWorking={false}
          trailing={false}
          expandSignal={false}
        />
      </NativeChatAgentContext>
    )

    expect(container.querySelector('[data-native-timeline="antigravity"]')).not.toBeNull()
    expect(container.querySelector('[data-antigravity-phase-badge="completed"]')).not.toBeNull()
    expect(container.querySelector('[data-antigravity-task-list="1"]')).not.toBeNull()
    expect(container.querySelector('[data-antigravity-artifacts="1"]')).not.toBeNull()
    expect(container.querySelector('[data-antigravity-browser-steps="1"]')).not.toBeNull()
    expect(container.querySelector('[data-antigravity-agent-manager="1"]')).not.toBeNull()

    const artifactBtn = container.querySelector(
      '[data-antigravity-artifact-kind="walkthrough"] button'
    )
    expect(artifactBtn).not.toBeNull()
    fireEvent.click(artifactBtn!)
    expect(container.textContent).toContain('Walkthrough summary')
  })

  it('renders repeated Antigravity phases with unique keys and never marks failed turns Completed', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const blocks: NativeChatBlock[] = [
      {
        type: 'tool-call',
        callId: '1',
        name: 'read_file',
        input: { path: 'a.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: '1', output: 'ok' },
      {
        type: 'tool-call',
        callId: '2',
        name: 'edit_file',
        input: { path: 'a.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: '2', output: 'ok' },
      {
        type: 'tool-call',
        callId: '3',
        name: 'read_file',
        input: { path: 'b.ts' },
        state: 'completed'
      },
      { type: 'tool-result', callId: '3', output: 'ok' },
      {
        type: 'tool-call',
        callId: '4',
        name: 'execute',
        input: { command: 'pnpm test' },
        state: 'failed',
        exitCode: 1
      },
      { type: 'tool-result', callId: '4', isError: true, output: 'boom' }
    ]

    const { container } = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatToolRun
          blocks={blocks}
          activeTurnIsWorking={false}
          trailing={false}
          expandSignal={true}
        />
      </NativeChatAgentContext>
    )

    expect(container.querySelector('[data-antigravity-terminal-status="failed"]')).not.toBeNull()
    expect(container.querySelector('[data-antigravity-phase-badge="completed"]')).toBeNull()
    expect(
      container
        .querySelector('[data-antigravity-phase-trail]')
        ?.getAttribute('data-antigravity-phase-trail')
    ).toBe('researching,executing,researching,verifying')
    expect(consoleError).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
