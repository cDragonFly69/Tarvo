// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { makeTab } from '@/store/terminals/testing/terminal-tab.test-fixture'
import WorktreeCardAgents from './WorktreeCardAgents'
import { clearWorktreeAgentExpansionStateForTests } from './worktree-card-agents-expansion-state'

const WORKTREE_ID = 'wt-compact-expansion'
const TAB_ID = 'tab-compact-expansion'
const PANE_KEYS = [
  `${TAB_ID}:11111111-1111-4111-8111-111111111111`,
  `${TAB_ID}:22222222-2222-4222-8222-222222222222`,
  `${TAB_ID}:33333333-3333-4333-8333-333333333333`,
  `${TAB_ID}:44444444-4444-4444-8444-444444444444`
]

let baseTime = 0
let updateSequence = 0

function setSessionState(index: number, state: 'working' | 'done' | 'failed' | 'waiting') {
  updateSequence += 1
  const stamp = baseTime + updateSequence * 1000
  // Why: failed is a settled done turn carrying a provider failure verdict, not a separate status state.
  const payloadState = state === 'failed' ? 'done' : state
  useAppStore.getState().setAgentStatus(
    PANE_KEYS[index],
    {
      state: payloadState,
      prompt: `Session ${index + 1} ${state}`,
      agentType: 'claude',
      ...(state === 'failed'
        ? {
            mainAgent: {
              state: 'done' as const,
              outcome: 'failure' as const,
              stateStartedAt: stamp
            }
          }
        : {})
    },
    'Claude',
    { updatedAt: stamp, stateStartedAt: stamp },
    { tabId: TAB_ID, worktreeId: WORKTREE_ID }
  )
}

function trackProjectionSubscriptions(projection: {
  subscribe: (channel: string, listener: () => void) => () => void
}) {
  const active = new Map<string, number>()
  const original = projection.subscribe.bind(projection)
  vi.spyOn(projection, 'subscribe').mockImplementation((channel, listener) => {
    active.set(channel, (active.get(channel) ?? 0) + 1)
    const unsubscribe = original(channel, listener)
    let released = false
    return () => {
      if (released) {
        return
      }
      released = true
      const remaining = (active.get(channel) ?? 0) - 1
      if (remaining <= 0) {
        active.delete(channel)
      } else {
        active.set(channel, remaining)
      }
      unsubscribe()
    }
  })
  return (prefix: string): number => {
    let total = 0
    for (const [channel, count] of active) {
      if (channel.startsWith(prefix)) {
        total += count
      }
    }
    return total
  }
}

function renderAgents() {
  const view = render(
    <TooltipProvider>
      <WorktreeCardAgents worktreeId={WORKTREE_ID} />
    </TooltipProvider>
  )
  const summaryButton = (): HTMLButtonElement =>
    view.container.querySelector('.compact-agent-summary-button') as HTMLButtonElement
  const rows = (): HTMLElement[] => [
    ...view.container.querySelectorAll<HTMLElement>('[data-workspace-agent-row]')
  ]
  return { ...view, summaryButton, rows }
}

beforeEach(() => {
  updateSequence = 0
  baseTime = Date.now() + 1000
  clearWorktreeAgentExpansionStateForTests()
  const tab = makeTab({ id: TAB_ID, worktreeId: WORKTREE_ID, title: 'Project sessions' })
  useAppStore.setState({
    tabsByWorktree: { [WORKTREE_ID]: [tab] },
    unifiedTabsByWorktree: {},
    terminalLayoutsByTabId: {},
    ptyIdsByTabId: {},
    runtimePaneTitlesByTabId: {},
    agentActivityDisplayMode: 'compact',
    showAgentModels: true
  })
  PANE_KEYS.forEach((_, index) => setSessionState(index, 'working'))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearWorktreeAgentExpansionStateForTests()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('releases hidden session rows on collapse while keeping project summary and background state live', async () => {
  const projection = useAppStore.getState().agentStatusByPaneKey.projection
  const activeSubscriptions = trackProjectionSubscriptions(projection)
  const { container, summaryButton, rows } = renderAgents()

  expect(summaryButton().getAttribute('aria-expanded')).toBe('false')
  expect(summaryButton().getAttribute('aria-label')).toContain('All 4 agents working')
  expect(rows()).toHaveLength(0)
  expect(activeSubscriptions('row\0')).toBe(0)

  act(() => {
    fireEvent.click(summaryButton())
  })
  await waitFor(() => expect(rows()).toHaveLength(4))
  expect(activeSubscriptions('row\0')).toBeGreaterThan(0)
  expect(activeSubscriptions('children\0')).toBeGreaterThan(0)
  expect(activeSubscriptions('status\0')).toBeGreaterThan(0)

  act(() => {
    fireEvent.click(summaryButton())
  })
  expect(rows()).toHaveLength(4)
  await waitFor(() => expect(rows()).toHaveLength(0), { timeout: 1500 })
  expect(activeSubscriptions('row\0')).toBe(0)
  expect(activeSubscriptions('children\0')).toBe(0)
  expect(activeSubscriptions('status\0')).toBe(0)
  expect(activeSubscriptions('groups\0')).toBeGreaterThan(0)
  expect(activeSubscriptions('roots\0')).toBeGreaterThan(0)

  const expectedStates = ['done', 'failed', 'waiting', 'working'] as const
  const summaryChecks = [
    ['3 working, 1 done', '1 unread'],
    ['1 failed, 2 working, 1 done', '1 unread'],
    ['1 waiting, 1 failed, 1 working, 1 done', '1 unread'],
    ['1 waiting, 1 failed, 1 working, 1 done', '1 unread']
  ] as const
  expectedStates.forEach((state, index) => {
    act(() => {
      setSessionState(index, state)
    })
    const label = summaryButton().getAttribute('aria-label') ?? ''
    expect(label).toContain(summaryChecks[index][0])
    expect(label).toContain(summaryChecks[index][1])
    expect(projection.row(PANE_KEYS[index])?.state).toBe(state === 'failed' ? 'done' : state)
    expect(container.querySelectorAll('[data-workspace-agent-row]')).toHaveLength(0)
    expect(activeSubscriptions('row\0')).toBe(0)
  })
  expect(useAppStore.getState().agentStatusByPaneKey.size).toBe(4)

  act(() => {
    fireEvent.click(summaryButton())
  })
  const reopenedRows = rows()
  expect(reopenedRows).toHaveLength(4)
  const visibleStates = new Map(
    reopenedRows.map((row) => [
      row.getAttribute('data-workspace-agent-row'),
      row.querySelector('[data-compact-agent-avatar]')?.getAttribute('data-avatar-state')
    ])
  )
  expect(visibleStates.get(PANE_KEYS[0])).toBe('done')
  expect(visibleStates.get(PANE_KEYS[1])).toBe('failed')
  expect(visibleStates.get(PANE_KEYS[2])).toBe('waiting')
  expect(visibleStates.get(PANE_KEYS[3])).toBe('working')
  expect(activeSubscriptions('row\0')).toBeGreaterThan(0)
})

it('keeps rows mounted when a card reopens before the collapse cleanup fires', async () => {
  const { summaryButton, rows } = renderAgents()
  act(() => {
    fireEvent.click(summaryButton())
  })
  await waitFor(() => expect(rows()).toHaveLength(4))
  act(() => {
    fireEvent.click(summaryButton())
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  expect(rows()).toHaveLength(4)
  act(() => {
    fireEvent.click(summaryButton())
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
  expect(rows()).toHaveLength(4)
  act(() => {
    fireEvent.click(summaryButton())
  })
  expect(rows()).toHaveLength(4)
  await waitFor(() => expect(rows()).toHaveLength(0), { timeout: 1500 })
})
