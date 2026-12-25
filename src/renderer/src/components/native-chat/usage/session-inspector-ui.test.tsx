// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionInspectorReport } from '../../../../../shared/session-inspector/session-inspector-types'
import { ContextBreakdownCard } from './ContextBreakdownCard'
import { RequestInspectorPanel } from './RequestInspectorPanel'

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

    // Compact tool summary shows fast... +2, search_web, 回复
    expect(container.querySelector('[data-request-row="req-1"]')?.textContent).toContain(
      'fast... +2'
    )
    expect(container.querySelector('[data-request-row="req-2"]')?.textContent).toContain(
      'search_web'
    )
    expect(container.querySelector('[data-request-row="req-3"]')?.textContent).toContain('回复')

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

    // Pressing Escape closes the panel
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
