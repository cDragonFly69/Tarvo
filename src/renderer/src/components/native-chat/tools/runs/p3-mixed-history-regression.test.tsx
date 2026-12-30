// @vitest-environment happy-dom
import { buildNativeChatTranscriptSlots } from '../../conversation/slots/native-chat-transcript-slots'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  agentRuntimeId,
  type AgentRuntimeId
} from '../../../../../../shared/native-chat/agent-runtime'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'

afterEach(cleanup)

describe('P3 mixed-session isolation, legacy history compatibility, and streaming stability', () => {
  it('handles legacy/missing/alias historical sessions without crashing or reviving running calls', () => {
    const legacyCases: readonly [string | undefined, AgentRuntimeId][] = [
      [undefined, 'generic'],
      ['', 'generic'],
      ['legacy-unknown-agent', 'generic'],
      ['claude', 'claude-code'],
      ['claude-agent-teams', 'claude-code'],
      ['dsh', 'deepseek-harness'],
      ['gemini', 'gemini-cli'],
      ['opencode2', 'opencode'],
      ['copilot', 'github-copilot'],
      ['grok', 'grok-build'],
      ['omp', 'generic'],
      ['muse', 'generic']
    ]
    const orphanedBlocks: NativeChatBlock[] = [
      {
        type: 'tool-call',
        callId: 'orphan',
        name: 'Read',
        input: { path: 'a.ts' },
        state: 'running'
      }
    ]

    for (const [legacyAgent, expectedRuntime] of legacyCases) {
      const resolved = agentRuntimeId(legacyAgent)
      expect(resolved).toBe(expectedRuntime)
      const view = render(
        <NativeChatAgentContext value={legacyAgent}>
          <NativeChatToolRun
            blocks={orphanedBlocks}
            activeTurnIsWorking={false}
            expandSignal={false}
          />
        </NativeChatAgentContext>
      )
      expect(
        view.container.querySelector('[data-native-chat-tool-run-state="settled"]')
      ).not.toBeNull()
      view.unmount()
    }
  })

  it('settles an earlier run on its own time while a later one is still working', () => {
    const { container } = render(
      <NativeChatToolRun
        blocks={[{ type: 'tool-call', callId: 'stale', name: 'Read', input: {}, state: 'running' }]}
        activeTurnIsWorking
        trailing={false}
        expandSignal={false}
        segmentStartedAt={1000}
        segmentCompletedAt={4000}
      />
    )
    const header = container.querySelector('[data-native-chat-tool-run-header]')
    expect(header?.getAttribute('data-native-chat-tool-run-state')).toBe('settled')
    expect(header?.textContent).toContain('Worked for 3s')
  })

  it('survives 40 rapid streaming rerenders across native runtimes without React #185 loops', () => {
    const runtimes = ['codex', 'claude-code', 'deepseek-harness', 'antigravity'] as const
    for (const runtime of runtimes) {
      const makeView = (step: number) => {
        const blocks: NativeChatBlock[] = Array.from(
          { length: Math.min(step + 1, 6) },
          (_, idx) => ({
            type: 'tool-call' as const,
            callId: `s-${idx}`,
            name: idx % 2 === 0 ? 'read_file' : 'execute',
            input: { path: `src/file-${idx}.ts`, command: `step ${step}` },
            state: idx === Math.min(step, 5) ? ('running' as const) : ('completed' as const)
          })
        )
        return (
          <NativeChatAgentContext value={runtime}>
            <NativeChatToolRun
              blocks={blocks}
              activeTurnIsWorking={true}
              trailing={true}
              expandSignal={false}
              disclosureId={`stress:${runtime}`}
            />
          </NativeChatAgentContext>
        )
      }
      const { container, rerender, unmount } = render(makeView(0))
      for (let i = 1; i < 40; i += 1) {
        rerender(makeView(i))
      }
      expect(container.querySelector(`[data-agent-runtime="${runtime}"]`)).not.toBeNull()
      unmount()
    }
  })
})

it('groups 52 thoughts by turn without losing mixed calls', () => {
  const messages = Array.from({ length: 52 }, (_, i) => ({
    id: String(i),
    role: 'reasoning' as const,
    source: 'transcript' as const,
    timestamp: i * 1000,
    completedAt: (i + 1) * 1000,
    state: 'completed' as const,
    blocks: [{ type: 'text' as const, text: `Inspect ${i}` }]
  }))
  const input = {
    messages,
    turnKeys: messages.map((_, i) => (i < 50 ? 'first' : 'second')),
    liveTurnKey: undefined,
    receipts: new Map(),
    turnStatuses: { active: null, completedByTurn: {} },
    turnDiffs: new Map(),
    expandedTurnKeys: new Set<string>(),
    isWorking: false,
    lifecycleWorking: false
  }
  expect(
    buildNativeChatTranscriptSlots(input).map((s) =>
      s.kind === 'message' ? s.workRun?.length : undefined
    )
  ).toEqual([50, 2])
  const mixed = buildNativeChatTranscriptSlots({
    ...input,
    messages: messages.map((message, i) =>
      i === 20
        ? {
            ...message,
            role: 'assistant',
            blocks: [{ type: 'tool-call', name: 'Read', state: 'completed', input: { path: 'a' } }]
          }
        : message
    )
  })
  expect(mixed[0]?.kind === 'message' && mixed[0].workRun?.[20]?.role).toBe('assistant')
})
