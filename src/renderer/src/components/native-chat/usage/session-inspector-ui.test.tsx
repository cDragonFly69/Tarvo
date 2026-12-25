// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatInspectorDuration,
  formatInspectorTokens,
  summarizeRequestTools
} from '../../../../../shared/session-inspector/session-inspector-format'
import type { SessionInspectorReport } from '../../../../../shared/session-inspector/session-inspector-types'
import { ContextBreakdownCard } from './ContextBreakdownCard'
import { NativeChatContextUsageRing } from './NativeChatContextUsageRing'
import { RequestInspectorDock, RequestInspectorPanel } from './RequestInspectorPanel'
import { setRequestInspectorDockOpen } from './session-inspector-store'
import {
  resolveComposerConversation,
  resolveComposerInspectorQuery
} from './use-composer-inspector-query'

const SAMPLE_REPORT: SessionInspectorReport = {
  providerLabel: 'Antigravity',
  contextBreakdown: {
    modelLabel: 'Gemini Neon',
    contextWindowTokens: 1_000_000,
    usedTokens: 95_000,
    usedPercent: 10,
    segments: [
      { key: 'messages', label: 'Messages', tokens: 22_000, percent: 2.2 },
      {
        key: 'memory_files',
        label: 'Memory files',
        tokens: 14_000,
        percent: 1.4,
        items: [
          { name: 'MEMORY.md', tokens: 8_000 },
          { name: 'AGENTS.md', tokens: 6_000 }
        ]
      },
      { key: 'system_tools', label: 'System tools', tokens: 11_000, percent: 1.1 },
      {
        key: 'mcp_tools',
        label: 'MCP tools',
        tokens: 12_000,
        percent: 1.2,
        items: [{ name: 'web/search', tokens: 12_000 }]
      },
      { key: 'system_prompt', label: 'System prompt', tokens: 4_250, percent: 0.4 },
      {
        key: 'skills',
        label: 'Skills',
        tokens: 30_000,
        percent: 3,
        items: [{ name: 'tavro-cli', tokens: 30_000 }]
      },
      { key: 'subagents', label: 'Subagents', tokens: 1_750, percent: 0.2 }
    ]
  },
  sessionTotals: {
    requestCount: 7,
    inputTokens: 548_000,
    outputTokens: 5_161,
    reasoningTokens: 1_200,
    cacheReadTokens: 389_000,
    cacheHitPercent: 71,
    totalTokens: 553_161
  },
  lastRequest: {
    inputTokens: 95_000,
    outputTokens: 2_994,
    reasoningTokens: 400,
    cacheReadTokens: 91_200,
    cacheHitPercent: 96,
    totalTokens: 97_994
  },
  turns: [
    {
      turnIndex: 1,
      userPreview: '你好，帮我看下当前上下文占用',
      requestCount: 1,
      durationMs: 9_000,
      requests: [
        {
          id: 'req-0',
          timestampMs: 1_766_659_000_000,
          timeLabel: '09:35:00',
          tools: [{ name: '回复', kind: 'reply' }],
          inputTokens: 56_000,
          outputTokens: 75,
          reasoningTokens: 20,
          cacheHitPercent: 0,
          durationMs: 9_000,
          detail: {
            tools: [{ name: '回复', kind: 'reply' }],
            cacheReadTokens: 0,
            cacheWriteTokens: 1_200,
            inputTokens: 56_000,
            outputTokens: 75,
            reasoningTokens: 20
          }
        }
      ]
    },
    {
      turnIndex: 2,
      userPreview: '对比一下请求追踪面板的缓存命中率',
      requestCount: 3,
      durationMs: 125_000,
      requests: [
        {
          id: 'req-1',
          timestampMs: 1_766_659_019_000,
          timeLabel: '09:36:59',
          tools: [
            { name: 'fast_batch_search', kind: 'search' },
            { name: 'fast_read_slices', kind: 'search' },
            { name: 'fast_outline', kind: 'search' }
          ],
          inputTokens: 58_000,
          outputTokens: 470,
          reasoningTokens: 100,
          cacheHitPercent: 0,
          durationMs: 11_000,
          detail: {
            tools: [
              { name: 'fast_batch_search', kind: 'search' },
              { name: 'fast_read_slices', kind: 'search' },
              { name: 'fast_outline', kind: 'search' }
            ],
            cacheReadTokens: 0,
            cacheWriteTokens: 4_000,
            inputTokens: 58_000,
            outputTokens: 470,
            reasoningTokens: 100
          }
        },
        {
          id: 'req-2',
          timestampMs: 1_766_659_060_000,
          timeLabel: '09:37:40',
          tools: [{ name: 'search_web', kind: 'search' }],
          inputTokens: 72_000,
          outputTokens: 890,
          reasoningTokens: 200,
          cacheHitPercent: 82,
          durationMs: 18_000,
          detail: {
            tools: [{ name: 'search_web', kind: 'search' }],
            cacheReadTokens: 59_040,
            cacheWriteTokens: 2_000,
            inputTokens: 72_000,
            outputTokens: 890,
            reasoningTokens: 200
          }
        },
        {
          id: 'req-3',
          timestampMs: 1_766_659_111_000,
          timeLabel: '09:38:31',
          tools: [{ name: '回复', kind: 'reply' }],
          inputTokens: 95_000,
          outputTokens: 2_994,
          reasoningTokens: 400,
          cacheHitPercent: 96,
          durationMs: 32_000,
          detail: {
            tools: [{ name: '回复', kind: 'reply' }],
            cacheReadTokens: 91_200,
            cacheWriteTokens: 0,
            inputTokens: 95_000,
            outputTokens: 2_994,
            reasoningTokens: 400
          }
        }
      ]
    }
  ]
}

afterEach(() => {
  setRequestInspectorDockOpen(false)
  cleanup()
})

describe('ContextBreakdownCard', () => {
  it('renders 7 segments, expands memory/mcp/skills items, shows cache hit rates, and triggers per-request navigation', () => {
    const onClose = vi.fn()
    const onOpenRequests = vi.fn()
    const { container } = render(
      <ContextBreakdownCard
        report={SAMPLE_REPORT}
        onClose={onClose}
        onOpenRequests={onOpenRequests}
      />
    )

    expect(container.querySelectorAll('[data-context-row]')).toHaveLength(7)
    expect(screen.getByText('Gemini Neon')).toBeTruthy()
    expect(screen.getAllByText('<1%').length).toBeGreaterThanOrEqual(2)
    expect(container.textContent).toContain('71%')
    expect(container.textContent).toContain('96%')

    // Expanding Memory files reveals MEMORY.md and AGENTS.md
    expect(container.querySelector('[data-context-item="MEMORY.md"]')).toBeNull()
    const memoryButton = container.querySelector<HTMLButtonElement>(
      '[data-context-row="memory_files"] button'
    )
    fireEvent.click(memoryButton!)
    expect(container.querySelector('[data-context-item="MEMORY.md"]')).toBeTruthy()
    expect(container.querySelector('[data-context-item="AGENTS.md"]')).toBeTruthy()

    // Clicking per-request row navigates to request inspector
    const openRequests = container.querySelector<HTMLButtonElement>('[data-open-request-inspector]')
    fireEvent.click(openRequests!)
    expect(onOpenRequests).toHaveBeenCalledTimes(1)

    // Close button invokes onClose
    fireEvent.click(screen.getByRole('button', { name: /关闭|Close/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('scales progress segments against contextWindowTokens and distinguishes system_tools green from mcp_tools yellow', () => {
    const { container } = render(
      <ContextBreakdownCard report={SAMPLE_REPORT} onClose={() => {}} onOpenRequests={() => {}} />
    )
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-context-progress-track] [data-segment]')
    )
    expect(buttons).toHaveLength(7)
    const totalPercent = buttons.reduce(
      (sum, button) => sum + Number.parseFloat(button.style.width || '0'),
      0
    )
    // 95,000 / 1,000,000 = 9.5%, leaving ~90.5% unused gray track
    expect(totalPercent).toBeCloseTo(9.5, 1)

    const systemTools = container.querySelector<HTMLButtonElement>('[data-segment="system_tools"]')
    const mcpTools = container.querySelector<HTMLButtonElement>('[data-segment="mcp_tools"]')
    expect(systemTools?.style.background).not.toBe(mcpTools?.style.background)
    expect(systemTools?.style.background).toMatch(/#4caf7d|rgb\(76,\s*175,\s*125\)/i)
    expect(mcpTools?.style.background).toMatch(/#e2b340|rgb\(226,\s*179,\s*64\)/i)
  })
})

describe('RequestInspectorPanel', () => {
  it('renders turn groups with red/amber/green cache tones, compact tool summaries, collapsible turns, and Esc close', () => {
    const onClose = vi.fn()
    const { container } = render(<RequestInspectorPanel report={SAMPLE_REPORT} onClose={onClose} />)

    // Latest turn (turn 2) is expanded by default, turn 1 is collapsed
    expect(container.querySelector('[data-request-row="req-1"]')).toBeTruthy()
    expect(container.querySelector('[data-request-row="req-0"]')).toBeNull()

    // Cache hit color tones: 0% -> zero (red), 82% -> amber, 96% -> green
    expect(
      container
        .querySelector('[data-request-row="req-1"] [data-cache-tone]')
        ?.getAttribute('data-cache-tone')
    ).toBe('zero')
    expect(
      container
        .querySelector('[data-request-row="req-2"] [data-cache-tone]')
        ?.getAttribute('data-cache-tone')
    ).toBe('amber')
    expect(
      container
        .querySelector('[data-request-row="req-3"] [data-cache-tone]')
        ?.getAttribute('data-cache-tone')
    ).toBe('green')

    // Compact tool summary shows fast... +2, search_web, Reply/回复
    expect(container.querySelector('[data-request-row="req-1"]')?.textContent).toContain(
      'fast... +2'
    )
    expect(container.querySelector('[data-request-row="req-2"]')?.textContent).toContain(
      'search_web'
    )
    expect(container.querySelector('[data-request-row="req-3"]')?.textContent).toMatch(/Reply|回复/)

    // Clicking a request row expands its tool list and cache detail
    const row1Button = container.querySelector<HTMLButtonElement>(
      '[data-request-row="req-1"] button'
    )
    fireEvent.click(row1Button!)
    expect(container.querySelector('[data-request-detail="req-1"]')?.textContent).toContain(
      'fast_batch_search'
    )

    // Clicking turn 1 expands turn 1 and collapses turn 2
    const turn1Button = container.querySelector<HTMLButtonElement>('[data-request-turn="1"] button')
    fireEvent.click(turn1Button!)
    expect(container.querySelector('[data-request-row="req-0"]')).toBeTruthy()
    expect(container.querySelector('[data-request-row="req-1"]')).toBeNull()

    // Pressing Escape inside the dialog invokes onClose exactly once (no duplicate listener)
    const aside = container.querySelector('aside')!
    fireEvent.keyDown(aside, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('renders duplicate tool invocations in one request without React duplicate key warnings', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reportWithDuplicateTools: SessionInspectorReport = {
      ...SAMPLE_REPORT,
      turns: [
        {
          turnIndex: 1,
          userPreview: 'repeat tool call',
          requestCount: 1,
          durationMs: 4_000,
          requests: [
            {
              id: 'req-dup',
              timestampMs: 1_766_659_000_000,
              timeLabel: '09:35:00',
              tools: [
                { name: 'search_web', kind: 'search' },
                { name: 'search_web', kind: 'search' }
              ],
              inputTokens: 10_000,
              outputTokens: 100,
              reasoningTokens: 0,
              cacheHitPercent: 90,
              durationMs: 4_000,
              detail: {
                tools: [
                  { name: 'search_web', kind: 'search' },
                  { name: 'search_web', kind: 'search' }
                ],
                cacheReadTokens: 9_000,
                cacheWriteTokens: 0,
                inputTokens: 10_000,
                outputTokens: 100,
                reasoningTokens: 0
              }
            }
          ]
        }
      ]
    }
    const { container } = render(
      <RequestInspectorPanel report={reportWithDuplicateTools} onClose={() => {}} />
    )
    fireEvent.click(
      container.querySelector<HTMLButtonElement>('[data-request-row="req-dup"] button')!
    )
    expect(container.querySelectorAll('[data-request-detail="req-dup"] > div')).toHaveLength(3)
    const dupKeyErrors = errorSpy.mock.calls.filter((args) =>
      String(args[0] ?? '').includes('same key')
    )
    expect(dupKeyErrors).toHaveLength(0)
    errorSpy.mockRestore()
  })
})

describe('multi-instance ring and single RequestInspectorDock', () => {
  it('mounts only one RequestInspectorDock, closes popover on open, and prevents unopened rings from clobbering the active report', () => {
    const otherReport: SessionInspectorReport = {
      ...SAMPLE_REPORT,
      providerLabel: 'Claude',
      contextBreakdown: { ...SAMPLE_REPORT.contextBreakdown, modelLabel: 'Claude Sonnet' }
    }
    const usage = {
      usedTokens: 95_000,
      windowTokens: 1_000_000,
      percentage: 10,
      estimated: false,
      rows: []
    }
    render(
      <div>
        <NativeChatContextUsageRing usage={usage} report={SAMPLE_REPORT} />
        <NativeChatContextUsageRing usage={usage} report={otherReport} />
        <RequestInspectorDock />
      </div>
    )
    const rings = document.querySelectorAll<HTMLButtonElement>(
      'button[data-native-chat-context-usage]'
    )
    expect(rings).toHaveLength(2)

    fireEvent.click(rings[0]!)
    expect(document.querySelector('[data-context-breakdown]')).toBeTruthy()
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-open-request-inspector]')!)

    // Popover closes and exactly one RequestInspectorDock opens with ring 0's report
    expect(document.querySelector('[data-context-breakdown]')).toBeNull()
    const docks = document.querySelectorAll('[data-request-inspector]')
    expect(docks).toHaveLength(1)
    expect(docks[0]?.textContent).toContain('Antigravity')
    expect(docks[0]?.textContent).not.toContain('Claude')
  })
})

describe('resolveComposerConversation and locale formatting', () => {
  it('resolves exact paneKey first and falls back safely to terminalTabId prefix', () => {
    const conversations = {
      'tab-1:leaf-a': {
        agent: 'claude',
        providerSession: { id: 's-a', transcriptPath: '/a.jsonl' }
      },
      'tab-1:leaf-b': { agent: 'codex', providerSession: { id: 's-b', transcriptPath: '/b.jsonl' } }
    }
    expect(resolveComposerConversation(conversations, 'tab-1:leaf-b', 'tab-1')?.agent).toBe('codex')
    expect(resolveComposerConversation(conversations, undefined, 'tab-1')?.agent).toBe('claude')
    expect(resolveComposerConversation(conversations, undefined, 'tab-2')).toBeUndefined()
  })

  it('prefers structured Native Chat session metadata and live usage over legacy conversation fallback', () => {
    const query = resolveComposerInspectorQuery({
      conversation: {
        agent: 'claude',
        providerSession: { id: 'legacy-id', transcriptPath: '/legacy.jsonl' }
      },
      structured: {
        agent: 'antigravity',
        sessionId: 'tavro-session-1',
        providerSessionId: 'ag-brain-uuid-1234',
        modelLabel: 'Gemini Neon',
        liveUsedTokens: 90_000,
        liveCacheReadTokens: 90_000,
        liveCacheHitPercent: 100,
        liveOutputTokens: 512,
        liveDurationMs: 2_400
      },
      workspacePath: '/Users/example/project',
      contextWindowTokens: 200_000
    })
    expect(query).toEqual({
      provider: 'antigravity',
      sessionId: 'ag-brain-uuid-1234',
      workspacePath: '/Users/example/project',
      transcriptPath: '/legacy.jsonl',
      modelLabel: 'Gemini Neon',
      contextWindowTokens: 200_000,
      liveUsedTokens: 90_000,
      liveCacheReadTokens: 90_000,
      liveCacheHitPercent: 100,
      liveOutputTokens: 512,
      liveDurationMs: 2_400
    })
  })

  it('formats tokens, durations, and reply summaries according to locale', () => {
    expect(formatInspectorTokens(58_000, 'zh-CN')).toBe('5.8万')
    expect(formatInspectorTokens(58_000, 'en-US')).toBe('58k')
    expect(formatInspectorTokens(1_200_000, 'en-US')).toBe('1.2M')
    expect(formatInspectorDuration(125_000, 'zh-CN')).toBe('2 分 5 秒')
    expect(formatInspectorDuration(125_000, 'en-US')).toBe('2m 5s')
    expect(summarizeRequestTools([], 'Reply')).toBe('Reply')
    expect(summarizeRequestTools([{ name: '回复', kind: 'reply' }], 'Reply')).toBe('Reply')
  })
})
