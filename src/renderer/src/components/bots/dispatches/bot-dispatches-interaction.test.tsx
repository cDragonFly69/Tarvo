// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resolveBotRowStatusMark } from '../BotActivityIndicator'
import {
  classifyDispatchBucket,
  drillIntoBotDispatch,
  getBotDrawerKey,
  groupBotDispatches,
  setBotDispatchesDrawerOpen,
  setBotSubsessionReturnOrigin,
  type BotDispatchEntry
} from './bot-dispatches-model'
import { BotDispatchesDrawer, BotDispatchesTriggerButton } from './BotDispatchesDrawer'
import { BotInlineDispatchesBar } from './BotInlineDispatchesBar'
import type { Bot } from '../../../../../shared/bot-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { WorktreeStatus } from '../../../../../shared/worktree/row-display/worktree-status-rollup'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

let mockChildWorktrees: Worktree[] = []
let mockStatusesById = new Map<string, WorktreeStatus>()

const mockSetActiveWorktree = vi.fn()
const mockStoreState = {
  repos: [{ id: 'repo-1', path: '/tmp/Tavro', displayName: 'Tavro', kind: 'git' }],
  projectGroups: [],
  worktreesByRepo: {},
  folderWorkspaces: [
    { id: 'fw-bot-alpha', path: '/tmp/bot-alpha', name: 'Release Bot', hostId: 'local' }
  ],
  agentStatusByPaneKey: {
    projection: {
      display: { roots: () => [] },
      row: () => undefined
    }
  },
  setActiveWorktree: mockSetActiveWorktree
}

vi.mock('@/store', () => ({
  useAppStore: Object.assign(
    (selector: (s: typeof mockStoreState) => unknown) => selector(mockStoreState),
    { getState: () => mockStoreState }
  )
}))

vi.mock('@/store/slices/runtime-status/views/use-runtime-status-view', () => ({
  useAppStoreWithHostStatuses: () => new Map()
}))

vi.mock('@/lib/bot-catalog', () => ({
  useBotsEnabled: () => true,
  useBots: () => [],
  openBotHomeTab: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('@/store/folder-workspaces/folder-workspace-record-index', () => ({
  selectFolderWorkspaceOnHost: (_state: unknown, folderWorkspaceId: string) =>
    folderWorkspaceId === 'fw-bot-alpha'
      ? { id: 'fw-bot-alpha', path: '/tmp/bot-alpha', name: 'Release Bot', hostId: 'local' }
      : undefined
}))

vi.mock('../use-bot-worker-statuses', () => ({
  useBotWorkerWorkspaces: () => ({
    childWorktrees: mockChildWorktrees,
    lineageChildrenByParentIdentity: new Map()
  }),
  useBotWorkerWorkspaceStatuses: () => mockStatusesById
}))

vi.mock('../items/use-bot-items', () => ({
  useBotItems: () => ({ read: { items: [] } })
}))

const mockBot = {
  id: 'bot-alpha',
  name: 'Release Bot',
  hostId: 'local',
  folderWorkspaceId: 'fw-bot-alpha',
  agent: 'codex'
} as unknown as Bot

describe('Minimal Bot status dots & 3-layer Bot dispatches model', () => {
  beforeEach(() => {
    mockSetActiveWorktree.mockReset()
    mockChildWorktrees = []
    mockStatusesById = new Map()
    setBotDispatchesDrawerOpen(null)
    setBotSubsessionReturnOrigin(null)
  })

  it('resolves own work, needs-you, unread, and idle status marks', () => {
    expect(resolveBotRowStatusMark({ ownStatus: 'working', attention: true, unread: false })).toBe(
      'working'
    )
    expect(
      resolveBotRowStatusMark({
        ownStatus: 'inactive',
        attention: true,
        unread: false,
        rolledStatus: 'failed'
      })
    ).toBe('needs-you')
    expect(
      resolveBotRowStatusMark({
        ownStatus: 'inactive',
        attention: false,
        unread: false,
        rolledStatus: 'failed'
      })
    ).toBe('needs-you')
    expect(
      resolveBotRowStatusMark({ ownStatus: 'monitoring', attention: false, unread: false })
    ).toBe('working')
    expect(resolveBotRowStatusMark({ ownStatus: 'inactive', attention: false, unread: true })).toBe(
      'unread'
    )
    expect(
      resolveBotRowStatusMark({ ownStatus: 'inactive', attention: false, unread: false })
    ).toBeNull()
  })

  it('groups dispatched sub-sessions into running, needs-you, and completed buckets', () => {
    expect(classifyDispatchBucket('permission')).toBe('needs-you')
    expect(classifyDispatchBucket('unconfirmed')).toBe('needs-you')
    expect(classifyDispatchBucket('working')).toBe('running')
    expect(classifyDispatchBucket('monitoring')).toBe('running')
    // Historical open/idle workspaces ('active', 'done', 'inactive', 'idle') must NOT count as running
    expect(classifyDispatchBucket('active')).toBe('completed')
    expect(classifyDispatchBucket('done')).toBe('completed')
    expect(classifyDispatchBucket('inactive')).toBe('completed')
    expect(classifyDispatchBucket('idle')).toBe('completed')

    const entries: BotDispatchEntry[] = [
      {
        id: '1',
        worktreeId: 'wt-1',
        botId: 'bot-alpha',
        itemUid: 'item-1',
        title: 'Fix sidebar gap',
        projectName: 'Tavro',
        agentType: 'codex',
        status: 'working',
        bucket: 'running',
        summary: 'Editing VirtualizedWorktreeViewport',
        updatedAt: 200
      },
      {
        id: '2',
        worktreeId: 'wt-2',
        botId: 'bot-alpha',
        itemUid: 'item-2',
        title: 'Approve migration',
        projectName: 'Tavro',
        agentType: 'claude',
        status: 'permission',
        bucket: 'needs-you',
        summary: 'Needs confirmation to run migration',
        updatedAt: 300
      },
      {
        id: '3',
        worktreeId: 'wt-3',
        botId: 'bot-alpha',
        itemUid: null,
        title: 'Audit lint',
        projectName: 'Tavro',
        agentType: 'antigravity',
        status: 'idle',
        bucket: 'completed',
        summary: '0 warnings',
        updatedAt: 100
      }
    ]

    const grouped = groupBotDispatches(entries)
    expect(grouped.running).toHaveLength(1)
    expect(grouped.needsYou).toHaveLength(1)
    expect(grouped.completed).toHaveLength(1)
    expect(grouped.activeCount).toBe(1)
    expect(grouped.totalCount).toBe(3)
  })

  it('does not count historical active/idle workers as running in trigger button or inline bar', () => {
    mockChildWorktrees = Array.from({ length: 43 }, (_, idx) => ({
      id: `wt-hist-${idx}`,
      repoId: 'repo-1',
      path: `/tmp/Tavro/wt-hist-${idx}`,
      branch: `worker-${idx}`,
      displayName: idx === 0 ? 'rust-codex-context-isolation' : `worker-${idx}`,
      hostId: 'local',
      lastActivityAt: 10_000 - idx
    })) as unknown as Worktree[]
    mockStatusesById = new Map(
      mockChildWorktrees.map((w, idx) => [w.id, idx < 29 ? 'active' : 'done'])
    )

    const { container } = render(
      <TooltipProvider>
        <BotDispatchesTriggerButton bot={mockBot} />
        <BotInlineDispatchesBar bot={mockBot} />
      </TooltipProvider>
    )

    const trigger = container.querySelector<HTMLButtonElement>('[data-bot-dispatches-trigger]')!
    expect(trigger.textContent).toContain('(43)')
    expect(trigger.textContent).not.toContain('29/43')

    const inlineBar = container.querySelector('[data-bot-inline-dispatches]')!
    expect(inlineBar.textContent).toContain('43 个子任务')
    expect(inlineBar.textContent).not.toContain('进行中')
    expect(inlineBar.textContent).not.toContain('正在执行任务')
  })

  it('shows running/total count only for genuinely working workers', () => {
    mockChildWorktrees = Array.from({ length: 5 }, (_, idx) => ({
      id: `wt-live-${idx}`,
      repoId: 'repo-1',
      path: `/tmp/Tavro/wt-live-${idx}`,
      branch: `live-${idx}`,
      displayName: `live-${idx}`,
      hostId: 'local',
      lastActivityAt: 5000 - idx
    })) as unknown as Worktree[]
    mockStatusesById = new Map<string, WorktreeStatus>([
      ['wt-live-0', 'working'],
      ['wt-live-1', 'monitoring'],
      ['wt-live-2', 'active'],
      ['wt-live-3', 'done'],
      ['wt-live-4', 'inactive']
    ])

    const { container } = render(
      <TooltipProvider>
        <BotDispatchesTriggerButton bot={mockBot} />
        <BotInlineDispatchesBar bot={mockBot} />
      </TooltipProvider>
    )

    const trigger = container.querySelector<HTMLButtonElement>('[data-bot-dispatches-trigger]')!
    expect(trigger.textContent).toContain('(2/5)')
    const inlineBar = container.querySelector('[data-bot-inline-dispatches]')!
    expect(inlineBar.textContent).toContain('2/5 进行中')
  })

  it('toggles the Layer 3 dispatches drawer and drills into a sub-session', () => {
    const { container } = render(
      <TooltipProvider>
        <BotDispatchesTriggerButton bot={mockBot} />
        <BotDispatchesDrawer bot={mockBot} />
      </TooltipProvider>
    )

    expect(container.querySelector('[data-bot-dispatches-drawer]')).toBeNull()
    const trigger = container.querySelector<HTMLButtonElement>('[data-bot-dispatches-trigger]')!
    fireEvent.click(trigger)
    expect(container.querySelector('[data-bot-dispatches-drawer]')).not.toBeNull()
    expect(screen.getByText('暂无派发的子会话')).toBeTruthy()

    act(() => {
      drillIntoBotDispatch(mockBot, 'wt-child-1')
    })
    expect(mockSetActiveWorktree).toHaveBeenCalledWith('wt-child-1')
    expect(getBotDrawerKey(mockBot)).toBe('local:bot-alpha')
    expect(container.querySelector('[data-bot-dispatches-drawer]')).toBeNull()
  })
})
