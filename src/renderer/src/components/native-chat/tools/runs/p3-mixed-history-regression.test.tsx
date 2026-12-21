// @vitest-environment happy-dom
import { buildNativeChatTranscriptSlots } from '../../conversation/slots/native-chat-transcript-slots'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  agentRuntimeId,
  agentRuntimeIds,
  type AgentRuntimeId
} from '../../../../../../shared/native-chat/agent-runtime'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'

afterEach(cleanup)

describe('P3 mixed-session isolation, legacy history compatibility, and streaming stability', () => {
  it('renders all 12 runtimes simultaneously in one tree with zero cross-contamination', () => {
    const blocks: NativeChatBlock[] = [
      {
        type: 'tool-call',
        callId: 't1',
        name: 'bash',
        input: { command: 'echo ok' },
        state: 'completed'
      },
      { type: 'tool-result', callId: 't1', output: 'ok' }
    ]

    const { container } = render(
      <div>
        {agentRuntimeIds.map((runtimeId) => (
          <section key={runtimeId} data-mixed-slot={runtimeId}>
            <NativeChatAgentContext value={runtimeId}>
              <NativeChatToolRun
                blocks={blocks}
                activeTurnIsWorking={false}
                trailing={false}
                expandSignal={true}
                disclosureId={`mixed:${runtimeId}`}
              />
            </NativeChatAgentContext>
          </section>
        ))}
      </div>
    )

    for (const runtimeId of agentRuntimeIds) {
      const slot = container.querySelector(`[data-mixed-slot="${runtimeId}"]`)
      expect(slot?.querySelector(`[data-agent-runtime="${runtimeId}"]`)).not.toBeNull()
      const classicAntigravity = runtimeId === 'antigravity'
      expect(Boolean(slot?.querySelector('[data-work-log]'))).toBe(!classicAntigravity)
      expect(Boolean(slot?.querySelector('[data-antigravity-tool-run]'))).toBe(classicAntigravity)
    }
  })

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

it('groups 52 thoughts by turn without changing classic sessions or losing mixed calls', () => {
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
  const sizes = (groupThoughts: boolean) =>
    buildNativeChatTranscriptSlots({ ...input, groupThoughts }).map((s) =>
      s.kind === 'message' ? s.workRun?.length : undefined
    )
  expect(sizes(true)).toEqual([50, 2])
  expect(sizes(false)).toHaveLength(52)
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
