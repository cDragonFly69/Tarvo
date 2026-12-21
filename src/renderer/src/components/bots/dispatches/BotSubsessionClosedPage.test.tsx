// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../../shared/bot-types'
import type { Tab, TabGroup } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { BotSubsessionClosedPage } from './BotSubsessionClosedPage'
import { BotSubsessionUnifiedHeaderView } from './BotSubsessionUnifiedHeader'
import type { BotDispatchEntry } from './bot-dispatches-model'
import {
  EMPTY_SUBSESSION_GROUPS,
  EMPTY_SUBSESSION_SLEPT_AT,
  EMPTY_SUBSESSION_TABS,
  activeSubsessionTab,
  clearSubsessionReopened,
  findSubsessionDispatchEntry,
  formatSubsessionExecutorLabel,
  isSubsessionReopened,
  markSubsessionReopened,
  resetSubsessionReopenedForTests,
  selectSubsessionActiveGroupId,
  selectSubsessionGroups,
  selectSubsessionSleptAt,
  selectSubsessionTabs,
  shortSubsessionCommitSha,
  subsessionClosedOutcomeOfEntry,
  subsessionShowsClosedPage,
  subsessionWorkspaceLabel,
  summarizeSubsessionTokenUsage,
  type SubsessionUsageSummary
} from './subsession-closed-model'
import { recordedWorkerRow } from '../../../../../shared/bots/bot-activity-recorded-workers'
import { structuredAgentSessionPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'

const BOT: Bot = {
  id: 'bot-rust',
  name: 'Rust 迁移',
  hostId: 'local',
  folder: 'rust',
  folderWorkspaceId: 'fw-rust',
  agent: 'codex',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: 'home-session',
  createdAt: 1,
  updatedAt: 1
}

const ORIGIN = {
  botId: BOT.id,
  botHostId: BOT.hostId,
  botName: BOT.name,
  subsessionWorktreeId: 'wt-sub',
  itemUid: 'item-1',
  title: '修复四项桌面 UI 细节'
}

const USAGE: SubsessionUsageSummary = {
  totalTokens: 1_216_000,
  inputTokens: 68_000,
  cacheCreationTokens: 40_000,
  cacheReadTokens: 1_092_000,
  outputTokens: 16_000,
  cacheHitPercent: 91
}

function pageProps(
  overrides: Partial<React.ComponentProps<typeof BotSubsessionClosedPage>> = {}
): React.ComponentProps<typeof BotSubsessionClosedPage> {
  return {
    bot: BOT,
    origin: ORIGIN,
    outcome: 'completed',
    taskTitle: '修复四项桌面 UI 细节',
    executorLabel: 'Codex · gpt-6.3-astra (medium)',
    workspaceLabel: 'feat-subsession-closed-state-page',
    elapsedLabel: '2m',
    commitSha: 'a1b2c3d',
    usage: USAGE,
    onReturn: vi.fn(),
    onReopen: vi.fn(),
    onCloseTab: vi.fn(),
    ...overrides
  }
}

function makeChatTab(id = 'tab-1', sessionId = 'session-1'): Tab {
  return {
    id,
    entityId: sessionId,
    worktreeId: 'wt-sub',
    groupId: 'group-1',
    executionHostId: 'local',
    contentType: 'agent-session',
    agentSessionAgent: 'codex',
    label: 'Session',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1,
    isPinned: false
  }
}

const GROUP: TabGroup = {
  id: 'group-1',
  worktreeId: 'wt-sub',
  activeTabId: 'tab-1',
  tabOrder: ['tab-1'],
  recentTabIds: []
}

beforeEach(async () => {
  await setRendererUiLanguage('en')
  resetSubsessionReopenedForTests()
})

afterEach(async () => {
  cleanup()
  resetSubsessionReopenedForTests()
  await setRendererUiLanguage('en')
})

describe('BotSubsessionClosedPage', () => {
  it('renders each closed outcome with its own title, description and status pill', async () => {
    await setRendererUiLanguage('zh')
    const expected = {
      completed: {
        title: '子会话已完成并自动归档',
        desc: '结果已汇报给对应 Bot，为释放资源按规则自动关闭。',
        status: '已完成',
        dot: 'completed'
      },
      stopped: {
        title: '子会话已停止并关闭',
        desc: '历史记录与工作区变更仍保留。',
        status: '已停止',
        dot: 'stopped'
      },
      failed: {
        title: '子会话因异常结束并已关闭',
        desc: '错误详情已同步至对应 Bot 与右侧任务卡片。',
        status: '异常结束',
        dot: 'failed'
      }
    } as const
    for (const outcome of ['completed', 'stopped', 'failed'] as const) {
      const { container, unmount } = render(<BotSubsessionClosedPage {...pageProps({ outcome })} />)
      expect(
        container
          .querySelector('[data-bot-subsession-closed]')
          ?.getAttribute('data-bot-subsession-closed')
      ).toBe(outcome)
      expect(container.querySelector('[data-bot-subsession-closed-title]')?.textContent).toBe(
        expected[outcome].title
      )
      expect(container.querySelector('[data-bot-subsession-closed-card]')?.textContent).toContain(
        expected[outcome].desc
      )
      const pill = container.querySelector('[data-bot-subsession-lifecycle]')
      expect(pill?.getAttribute('data-bot-subsession-lifecycle')).toBe('closed')
      expect(pill?.getAttribute('data-bot-subsession-closed-outcome')).toBe(outcome)
      const dot = pill?.querySelector('[data-bot-subsession-status-dot]')
      expect(dot?.getAttribute('data-bot-subsession-status-dot')).toBe(expected[outcome].dot)
      expect(container.querySelector('[data-bot-subsession-meta="status"]')?.textContent).toContain(
        expected[outcome].status
      )
      const header = container.querySelector('[data-bot-subsession-header]')
      expect(header?.className).toContain('h-10')
      unmount()
    }
  })

  it('renders the English closed copy and action labels', () => {
    const { container } = render(<BotSubsessionClosedPage {...pageProps({ outcome: 'failed' })} />)
    expect(container.querySelector('[data-bot-subsession-closed-title]')?.textContent).toBe(
      'Subsession ended with an error and was closed'
    )
    expect(container.querySelector('[data-bot-subsession-closed-card]')?.textContent).toContain(
      'The error details were synced to the bot and the item card on the right.'
    )
    expect(
      container.querySelector('[data-bot-subsession-closed-action="return"]')?.textContent
    ).toContain('Back to Rust 迁移')
    expect(
      container.querySelector('[data-bot-subsession-closed-action="reopen"]')?.textContent
    ).toBe('View transcript / Reopen session')
    expect(
      container.querySelector('[data-bot-subsession-closed-action="close-tab"]')?.textContent
    ).toBe('Close tab')
  })

  it('shows token and cache stats only when usage data exists', () => {
    const withUsage = render(<BotSubsessionClosedPage {...pageProps()} />)
    const usageRow = withUsage.container.querySelector('[data-bot-subsession-meta="usage"]')
    expect(usageRow?.textContent).toContain('Total 1.2M tok · Cache hit 91%')
    expect(usageRow?.textContent).toContain('Input 68k tok')
    expect(usageRow?.textContent).toContain('Cache read 1.1M tok')
    expect(usageRow?.textContent).toContain('Output 16k tok')
    expect(withUsage.container.textContent).not.toContain('NaN')
    withUsage.unmount()

    const withoutUsage = render(<BotSubsessionClosedPage {...pageProps({ usage: null })} />)
    expect(withoutUsage.container.querySelector('[data-bot-subsession-meta="usage"]')).toBeNull()
    expect(withoutUsage.container.querySelector('[data-bot-subsession-usage]')).toBeNull()
    expect(withoutUsage.container.textContent).not.toContain('NaN')
  })

  it('wires the three actions to their callbacks', () => {
    const onReturn = vi.fn()
    const onReopen = vi.fn()
    const onCloseTab = vi.fn()
    const { container } = render(
      <BotSubsessionClosedPage {...pageProps({ onReturn, onReopen, onCloseTab })} />
    )
    fireEvent.click(container.querySelector('[data-bot-subsession-closed-action="return"]')!)
    fireEvent.click(container.querySelector('[data-bot-subsession-closed-action="reopen"]')!)
    fireEvent.click(container.querySelector('[data-bot-subsession-closed-action="close-tab"]')!)
    expect(onReturn).toHaveBeenCalledTimes(1)
    expect(onReopen).toHaveBeenCalledTimes(1)
    expect(onCloseTab).toHaveBeenCalledTimes(1)
  })

  it('renders a 40px unified header with closed status and no keep-open action', () => {
    const { container } = render(
      <BotSubsessionUnifiedHeaderView
        bot={BOT}
        origin={ORIGIN}
        state={null}
        closedOutcome="failed"
        nowMs={0}
        onKeepOpen={vi.fn()}
        onReturn={vi.fn()}
        actions={null}
      />
    )
    const header = container.querySelector('[data-bot-subsession-header]')
    expect(header?.className).toContain('h-10')
    expect(container.querySelector('[data-worker-keep-open]')).toBeNull()
    const pill = container.querySelector('[data-bot-subsession-lifecycle="closed"]')
    expect(pill?.getAttribute('data-bot-subsession-closed-outcome')).toBe('failed')
  })
})

describe('subsession closed model and selectors', () => {
  it('uses stable empty references and returns raw store slices', () => {
    const state = {
      unifiedTabsByWorktree: {},
      groupsByWorktree: {},
      activeGroupIdByWorktree: {},
      structuredChatSleptAtByPaneKey: undefined
    }
    expect(selectSubsessionTabs(state, 'wt')).toBe(EMPTY_SUBSESSION_TABS)
    expect(selectSubsessionTabs(state, 'wt')).toBe(selectSubsessionTabs(state, 'wt'))
    expect(selectSubsessionGroups(state, 'wt')).toBe(EMPTY_SUBSESSION_GROUPS)
    expect(selectSubsessionSleptAt(state)).toBe(EMPTY_SUBSESSION_SLEPT_AT)
    expect(selectSubsessionActiveGroupId(state, 'wt')).toBeUndefined()

    const tab = makeChatTab()
    const tabs = [tab]
    const groups = [GROUP]
    const activeState = {
      unifiedTabsByWorktree: { 'wt-sub': tabs },
      groupsByWorktree: { 'wt-sub': groups },
      activeGroupIdByWorktree: { 'wt-sub': 'group-1' },
      structuredChatSleptAtByPaneKey: {}
    }
    expect(selectSubsessionTabs(activeState, 'wt-sub')).toBe(tabs)
    expect(selectSubsessionGroups(activeState, 'wt-sub')).toBe(groups)
    expect(activeSubsessionTab(tabs, groups, 'group-1')).toBe(tab)
  })

  it('shows the closed page only for an empty pane or a slept chat tab', () => {
    const tab = makeChatTab()
    const slept = {
      [structuredAgentSessionPaneKey(tab.id, tab.entityId)]: 123
    }
    expect(
      subsessionShowsClosedPage({
        outcome: 'completed',
        activeTab: null,
        sleptAtByPaneKey: {}
      })
    ).toBe(true)
    expect(
      subsessionShowsClosedPage({
        outcome: 'completed',
        activeTab: tab,
        sleptAtByPaneKey: slept
      })
    ).toBe(true)
    expect(
      subsessionShowsClosedPage({
        outcome: 'completed',
        activeTab: tab,
        sleptAtByPaneKey: { [structuredAgentSessionPaneKey(tab.id, tab.entityId)]: null }
      })
    ).toBe(false)
    expect(
      subsessionShowsClosedPage({
        outcome: null,
        activeTab: null,
        sleptAtByPaneKey: slept
      })
    ).toBe(false)
    expect(
      subsessionShowsClosedPage({
        outcome: 'completed',
        activeTab: tab,
        sleptAtByPaneKey: slept,
        reopened: true
      })
    ).toBe(false)
    const terminalTab: Tab = { ...tab, contentType: 'terminal' }
    expect(
      subsessionShowsClosedPage({
        outcome: 'completed',
        activeTab: terminalTab,
        sleptAtByPaneKey: {}
      })
    ).toBe(false)
  })

  it('maps completed, stopped and failed workers to the three closed outcomes', () => {
    const record = {
      dispatchId: 'd1',
      taskId: 't',
      runId: 'r',
      title: 'Task',
      state: 'completed',
      agent: 'codex',
      liveness: 'exited',
      host: 'local',
      worktreeId: 'wt-sub',
      paneKey: null,
      chatSessionId: 'session-1',
      startedAt: 1,
      settledAt: 2
    } as const
    const row = recordedWorkerRow(record, { kind: 'chat' }, null)
    const entry: BotDispatchEntry = {
      id: 'd1',
      worktreeId: 'wt-sub',
      worker: row,
      botId: BOT.id,
      itemUid: null,
      title: 'Task',
      projectName: null,
      agentType: 'codex',
      status: 'done',
      bucket: 'completed',
      summary: null,
      updatedAt: 2
    }
    expect(subsessionClosedOutcomeOfEntry(entry)).toBe('completed')
    expect(
      subsessionClosedOutcomeOfEntry({
        ...entry,
        worker: row.worker ? { ...row, worker: { ...row.worker, state: 'stopped' } } : row
      })
    ).toBe('stopped')
    expect(
      subsessionClosedOutcomeOfEntry({
        ...entry,
        worker: row.worker ? { ...row, worker: { ...row.worker, state: 'failed' } } : row
      })
    ).toBe('failed')
    expect(
      subsessionClosedOutcomeOfEntry({
        ...entry,
        worker: row.worker ? { ...row, worker: { ...row.worker, state: 'working' } } : row
      })
    ).toBeNull()
    const dispatches = {
      running: [],
      needsYou: [],
      completed: [entry],
      active: [],
      activeCount: 0,
      totalCount: 1
    }
    expect(findSubsessionDispatchEntry(dispatches, 'wt-sub')?.id).toBe('d1')
    expect(findSubsessionDispatchEntry(dispatches, 'wt-other')).toBeNull()
    expect(findSubsessionDispatchEntry(dispatches, 'wt-sub', 'unrelated')).toBeNull()
    const running = {
      ...entry,
      id: 'd2',
      startedAt: 3,
      worker: recordedWorkerRow(
        { ...record, dispatchId: 'd2', state: 'working', chatSessionId: 'session-2' },
        { kind: 'chat' },
        null
      )
    }
    const shared = { ...dispatches, active: [running] }
    expect(findSubsessionDispatchEntry(shared, 'wt-sub')).toBe(running)
    expect(findSubsessionDispatchEntry(shared, 'wt-sub', 'session-1')).toBe(entry)
  })

  it('summarizes token usage and hides missing or zero data', () => {
    expect(summarizeSubsessionTokenUsage([])).toBeNull()
    expect(
      summarizeSubsessionTokenUsage([
        { inputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 0, outputTokens: 0 },
        {
          inputTokens: Number.NaN,
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: 0,
          outputTokens: 0
        }
      ])
    ).toBeNull()
    const summary = summarizeSubsessionTokenUsage([
      {
        inputTokens: 68_000,
        cacheCreationInputTokens: 40_000,
        cacheReadInputTokens: 1_092_000,
        outputTokens: 16_000
      }
    ])
    expect(summary).toEqual({
      totalTokens: 1_216_000,
      inputTokens: 68_000,
      cacheCreationTokens: 40_000,
      cacheReadTokens: 1_092_000,
      outputTokens: 16_000,
      cacheHitPercent: 91
    })
    const uncached = summarizeSubsessionTokenUsage([
      {
        inputTokens: 500,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
        outputTokens: 100
      }
    ])
    expect(uncached?.cacheHitPercent).toBeNull()
    expect(uncached?.totalTokens).toBe(600)
    expect(
      summarizeSubsessionTokenUsage([
        {
          inputTokens: -5,
          cacheCreationInputTokens: -1,
          cacheReadInputTokens: -2,
          outputTokens: -3
        }
      ])
    ).toBeNull()
  })

  it('formats display helpers without placeholder noise', () => {
    expect(
      formatSubsessionExecutorLabel({ provider: 'Codex', model: 'gpt-6.3-astra', effort: 'medium' })
    ).toBe('Codex · gpt-6.3-astra (medium)')
    expect(formatSubsessionExecutorLabel({ provider: 'Codex', model: 'default' })).toBe('Codex')
    expect(
      formatSubsessionExecutorLabel({ provider: '  ', model: 'unknown', effort: 'none' })
    ).toBeNull()
    expect(
      subsessionWorkspaceLabel(
        { branch: 'refs/heads/feat/x', displayName: 'Display', path: '/tmp/x' },
        'fallback'
      )
    ).toBe('feat/x')
    expect(subsessionWorkspaceLabel({ displayName: 'Display' }, 'fallback')).toBe('Display')
    expect(shortSubsessionCommitSha('a1b2c3d4e5f6')).toBe('a1b2c3d')
    expect(shortSubsessionCommitSha('not-a-sha')).toBeNull()
  })

  it('tracks user reopen state per subsession key and clears it on close', () => {
    expect(isSubsessionReopened('wt\u0000d1')).toBe(false)
    markSubsessionReopened('wt\u0000d1')
    expect(isSubsessionReopened('wt\u0000d1')).toBe(true)
    expect(isSubsessionReopened('wt\u0000d2')).toBe(false)
    clearSubsessionReopened('wt\u0000d1')
    expect(isSubsessionReopened('wt\u0000d1')).toBe(false)
  })
})
