import { describe, expect, it } from 'vitest'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { dispatchEntrySummary, dispatchEntryTitle } from './bot-dispatch-copy'

const PREAMBLE = `You are working inside Tavro, a multi-agent IDE. You are a dispatched worker.
Your task ID is: task_7

=== CLI COMMANDS ===

\`\`\`sh
tavro orchestration check --terminal term_7
\`\`\`

=== TASK ===
# 优化会话面板布局
修复窄侧栏头部重叠。`

function entry(overrides: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    paneKey: 'pane-1',
    state: 'working',
    prompt: PREAMBLE,
    updatedAt: 1,
    stateStartedAt: 1,
    stateHistory: [],
    ...overrides
  }
}

describe('dispatchEntryTitle', () => {
  it('extracts the authored task line from the dispatch preamble', () => {
    expect(dispatchEntryTitle(entry(), 'fallback-title')).toBe('优化会话面板布局')
  })

  it('falls back to the workspace name when only boilerplate is present', () => {
    const preambleOnly = entry({ prompt: 'You are working inside Tavro, a multi-agent IDE.' })
    expect(dispatchEntryTitle(preambleOnly, 'fallback-title')).toBe('fallback-title')
  })
})

describe('dispatchEntrySummary', () => {
  it('prefers assistant prose and ignores tool output previews', () => {
    expect(
      dispatchEntrySummary(
        entry({
          lastAssistantMessage: '已修复两处样式覆盖',
          lastAssistantMessageIsToolOutput: true,
          toolName: 'Bash',
          toolInput: 'git status'
        }),
        'running'
      )
    ).toBe('Bash · git status')
    expect(
      dispatchEntrySummary(entry({ lastAssistantMessage: '已修复两处样式覆盖' }), 'running')
    ).toBe('已修复两处样式覆盖')
  })
})
