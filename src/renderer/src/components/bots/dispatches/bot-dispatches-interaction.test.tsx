// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resolveMinimalBotDotStatus } from '../SidebarBotsNavEntry'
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
import type { Bot } from '../../../../../shared/bot-types'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

const mockSetActiveWorktree = vi.fn()
const mockStoreState = {
  repos: [{ id: 'repo-1', path: '/tmp/Tavro', displayName: 'Tavro', kind: 'git' }],
  worktreesByRepo: {},
  folderWorkspaces: [],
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

vi.mock('../use-bot-worker-statuses', () => ({
  useBotWorkerWorkspaces: () => ({
    childWorktrees: [],
    lineageChildrenByParentIdentity: new Map()
  }),
  useBotWorkerWorkspaceStatuses: () => new Map()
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
    setBotDispatchesDrawerOpen(null)
    setBotSubsessionReturnOrigin(null)
  })

  it('prioritizes needs-you amber dot over working blue dot, and omits dot when idle', () => {
    expect(resolveMinimalBotDotStatus({ attention: true, status: 'working' })).toBe('needs-you')
    expect(resolveMinimalBotDotStatus({ attention: false, status: 'failed' })).toBe('needs-you')
    expect(resolveMinimalBotDotStatus({ attention: false, status: 'working' })).toBe('working')
    expect(resolveMinimalBotDotStatus({ attention: false, status: 'monitoring' })).toBe('working')
    expect(resolveMinimalBotDotStatus({ attention: false, status: 'idle' })).toBeNull()
  })

  it('groups dispatched sub-sessions into running, needs-you, and completed buckets', () => {
    expect(classifyDispatchBucket('permission')).toBe('needs-you')
    expect(classifyDispatchBucket('unconfirmed')).toBe('needs-you')
    expect(classifyDispatchBucket('working')).toBe('running')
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
    expect(grouped.activeCount).toBe(2)
    expect(grouped.totalCount).toBe(3)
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
