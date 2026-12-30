// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { useAppStore } from '@/store'
import { SidebarBotsNavEntry } from '@/components/bots/SidebarBotsNavEntry'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { Bot } from '../../../../../../shared/bot-types'
import { VirtualizedWorktreeViewport } from './VirtualizedWorktreeViewport'
import type { VirtualizedWorktreeViewportProps } from './viewport-props'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

const mockBots: Bot[] = [
  {
    id: 'bot-1',
    name: 'Release Bot',
    hostId: 'local',
    folderWorkspaceId: 'fw-bot-1',
    agent: 'codex'
  } as unknown as Bot
]

vi.mock('@/lib/bot-catalog', () => ({
  useBotsEnabled: () => true,
  useBots: () => mockBots,
  useBotHomeWorkspaces: () => [
    {
      id: 'fw-bot-1',
      path: '/tmp/bot-1',
      name: 'Release Bot',
      hostId: 'local',
      createdAt: 1000
    }
  ],
  openBotHomeTab: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('@/components/bots/use-bot-listed-worktree-identities', () => ({
  useBotListedWorktreeIdentities: () => new Set(['local::wt-bot-live'])
}))

vi.mock('@/components/bots/use-bot-worker-statuses', () => ({
  useBotWorkerWorkspaces: () => ({
    childWorktrees: [],
    lineageChildrenByParentIdentity: new Map()
  }),
  useBotWorkerWorkspaceStatuses: () => new Map(),
  useLiveWorkspaceStatusMap: () => new Map(),
  useLiveWorkspaceStatuses: () => []
}))

vi.mock('@/components/bots/items/use-bot-items', () => ({
  useBotItems: () => ({ read: { items: [] } })
}))

// Ensure TanStack Virtual renders all rows synchronously in happy-dom without relying on layout measurement.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (opts: {
    count: number
    estimateSize: (index: number) => number
    getItemKey?: (index: number) => string | number
  }) => {
    let offset = 0
    const items = Array.from({ length: opts.count }, (_, index) => {
      const size = opts.estimateSize(index)
      const start = offset
      offset += size
      return {
        index,
        key: opts.getItemKey ? opts.getItemKey(index) : index,
        start,
        end: offset,
        size,
        lane: 0
      }
    })
    return {
      getVirtualItems: () => items,
      getTotalSize: () => offset,
      measurementsCache: items,
      elementsCache: new Map(),
      measureElement: () => {},
      scrollToIndex: () => {},
      scrollToOffset: () => {},
      scrollOffset: 0
    }
  }
}))

function makeRepo(id: string, displayName: string): Repo {
  return {
    id,
    path: `/tmp/${displayName}`,
    displayName,
    kind: 'git',
    hostId: 'local'
  } as unknown as Repo
}

function makeWorktree(
  id: string,
  repoId: string,
  opts: Partial<Worktree> & { bot?: string } = {}
): Worktree {
  return {
    id,
    repoId,
    path: `/tmp/${repoId}/${id}`,
    branch: id,
    displayName: opts.displayName ?? id,
    hostId: 'local',
    isMainWorktree: false,
    isPinned: false,
    lastActivityAt: 1000,
    ...opts
  } as unknown as Worktree
}

function makeItemRow(worktree: Worktree, sectionKey: string, depth = 0): HostSectionRow {
  return {
    type: 'item',
    rowKey: `${sectionKey}::${worktree.id}`,
    sectionKey,
    worktree,
    depth,
    groupDepth: 1,
    isLastLineageChild: false,
    lineageChildCount: 0
  } as unknown as HostSectionRow
}

function makeHeaderRow(repo: Repo, count: number): HostSectionRow {
  return {
    type: 'header',
    key: `repo:${repo.id}`,
    label: repo.displayName ?? repo.id,
    icon: { kind: 'project', color: '#6b7280' },
    count,
    repo,
    groupDepth: 0
  } as unknown as HostSectionRow
}

function buildRealisticSidebarProps(
  overrides: Partial<VirtualizedWorktreeViewportProps> = {}
): VirtualizedWorktreeViewportProps {
  const repoA = makeRepo('repo-a', 'Tavro')
  const repoB = makeRepo('repo-b', 'Kernex')
  const repoEmpty = makeRepo('repo-empty', 'EmptyProj')

  // 7 worktrees across 3 projects (pinned, regular, empty-session, live bot worker, orphan bot history)
  // When groupBy === 'repo' and inline-agents is enabled, flattenProjectItemRows collapses these 10 rows
  // into fewer renderRows (6 rows), directly exercising the rows.length > renderRows.length invariant
  // that previously threw TypeError: Cannot read properties of undefined (reading 'parent').
  const wtA1 = makeWorktree('wt-a1', 'repo-a', { isPinned: true, lastActivityAt: 5000 })
  const wtA2 = makeWorktree('wt-a2', 'repo-a', { lastActivityAt: 4000 })
  const wtA3 = makeWorktree('wt-a3', 'repo-a', { lastActivityAt: 3000 })
  const wtABotLive = makeWorktree('wt-bot-live', 'repo-a', { bot: 'bot-1', lastActivityAt: 6000 })
  const wtABotOrphan = makeWorktree('wt-bot-orphan', 'repo-a', {
    bot: 'deleted-bot',
    lastActivityAt: 2500
  })
  const wtB1 = makeWorktree('wt-b1', 'repo-b', { lastActivityAt: 2000 })
  const wtB2 = makeWorktree('wt-b2', 'repo-b', { lastActivityAt: 1500 })

  const worktrees = [wtA1, wtA2, wtA3, wtABotLive, wtABotOrphan, wtB1, wtB2]
  const rows: HostSectionRow[] = [
    makeHeaderRow(repoA, 5),
    makeItemRow(wtA1, 'repo:repo-a', 0),
    makeItemRow(wtA2, 'repo:repo-a', 0),
    makeItemRow(wtA3, 'repo:repo-a', 1),
    makeItemRow(wtABotLive, 'repo:repo-a', 0),
    makeItemRow(wtABotOrphan, 'repo:repo-a', 0),
    makeHeaderRow(repoB, 2),
    makeItemRow(wtB1, 'repo:repo-b', 0),
    makeItemRow(wtB2, 'repo:repo-b', 0),
    makeHeaderRow(repoEmpty, 0)
  ]

  const repoMap = new Map<string, Repo>([
    [repoA.id, repoA],
    [repoB.id, repoB],
    [repoEmpty.id, repoEmpty]
  ])
  const worktreeMap = new Map<string, Worktree>(worktrees.map((w) => [w.id, w]))

  return {
    rows,
    activeWorktreeId: wtA1.id,
    activeWorkspaceExecutionHostId: 'local',
    currentWorktreeId: wtA1.id,
    groupBy: 'repo',
    pinnedDisplayPolicy: 'duplicate-in-groups',
    projectOrderBy: 'manual',
    toggleGroup: vi.fn(),
    collapsedGroups: new Set<string>(),
    handleCreateForRepo: vi.fn(),
    handleOpenRepoSettings: vi.fn(),
    handleOpenWorktreeVisibility: vi.fn(),
    handleShowImportedWorktrees: vi.fn(),
    handleKeepImportedWorktreesHidden: vi.fn(),
    importedWorktreeCardActionState: new Map(),
    handleOpenSuppressExternalWorktreeInbox: vi.fn(),
    newExternalWorktreeInboxActionState: new Map(),
    handleRemoveProject: vi.fn(),
    handleCreateGroupFromRepo: vi.fn(),
    handleMoveProjectToGroup: vi.fn(),
    handleRemoveProjectFromGroup: vi.fn(),
    handleRenameProjectGroup: vi.fn(),
    handleDeleteProjectGroup: vi.fn(),
    handleCreateFolderWorkspace: vi.fn(),
    activeModal: 'none',
    pendingRevealWorktree: null,
    pendingRevealSidebarRow: null,
    clearPendingRevealWorktreeId: vi.fn(),
    clearPendingRevealSidebarRow: vi.fn(),
    agentSendTargetWorktreeId: null,
    worktrees,
    folderWorkspaces: [],
    selectedWorktreeIds: new Set<string>(),
    selectedWorktrees: [],
    onSelectionGesture: vi.fn(() => false),
    onImmediateWorktreeActivate: vi.fn(),
    onContextMenuSelect: vi.fn(() => []),
    repoMap,
    defaultHostId: 'local',
    worktreeMap,
    worktreeLineageById: {},
    childrenByParentIdentity: new Map(),
    allRepoIds: [repoA.id, repoB.id, repoEmpty.id],
    onReorderHostSections: vi.fn(),
    onHostDragActiveChange: vi.fn(),
    prCache: {},
    hostedReviewCache: {},
    workspaceStatuses: [],
    onMoveWorktreeToStatus: vi.fn(),
    onMoveWorktreesToStatus: vi.fn(),
    onMoveWorktreesToStatusAtIndex: vi.fn(),
    onPinWorktree: vi.fn(),
    onPinWorktrees: vi.fn(),
    onDropWorktreesOnWorkspaceBoard: vi.fn(),
    workspaceBoardOpen: false,
    onWorkspaceBoardDragPreviewStart: vi.fn(),
    onWorkspaceBoardDragPreviewCommit: vi.fn(),
    onWorkspaceBoardDragPreviewCancel: vi.fn(),
    shouldShowWorkspaceBoardDropIndicator: vi.fn(() => false),
    onReorderWorktrees: vi.fn(),
    scrollOffsetRef: { current: 0 },
    scrollAnchorRef: { current: null },
    ...overrides
  }
}

describe('VirtualizedWorktreeViewport full-mount regression (BUG-019)', () => {
  beforeEach(() => {
    useAppStore.setState((state) => ({
      ...state,
      worktreeCardProperties: ['inline-agents'],
      settings: {
        ...state.settings,
        compactWorktreeCards: false
      } as typeof state.settings
    }))
  })

  it('mounts multi-project flattened sidebar with Bots without triggering ErrorBoundary', () => {
    const capturedErrors: unknown[] = []
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      capturedErrors.push(args)
    })
    const props = buildRealisticSidebarProps()

    const { container, rerender } = render(
      <TooltipProvider>
        <RecoverableRenderErrorBoundary
          boundaryId="sidebar.worktrees"
          surface="sidebar"
          resetKey="workspaces"
          title="工作区列表出现错误"
          description="活动工作区保持打开状态，重试列表或切换视图。"
        >
          <div>
            <SidebarBotsNavEntry />
            <VirtualizedWorktreeViewport {...props} />
          </div>
        </RecoverableRenderErrorBoundary>
      </TooltipProvider>
    )

    // Must NOT fall into ErrorBoundary
    if (screen.queryByText('工作区列表出现错误') !== null) {
      throw new Error(`ErrorBoundary caught: ${capturedErrors.map((e) => String(e)).join('\n')}`)
    }
    expect(screen.queryByText('工作区列表出现错误')).toBeNull()
    expect(container.querySelector('[data-worktree-sidebar]')).not.toBeNull()
    // Must render project headers and Bots section
    expect(screen.getByText('Tavro')).toBeTruthy()
    expect(screen.getByText('Kernex')).toBeTruthy()
    expect(screen.getByText('EmptyProj')).toBeTruthy()
    expect(container.querySelector('[data-sidebar-bots-entry]')).not.toBeNull()

    // Switch groupBy filter ('repo' -> 'none' -> 'repo') and collapse/expand without throwing
    act(() => {
      rerender(
        <TooltipProvider>
          <RecoverableRenderErrorBoundary
            boundaryId="sidebar.worktrees"
            surface="sidebar"
            resetKey="workspaces"
            title="工作区列表出现错误"
            description="活动工作区保持打开状态，重试列表或切换视图。"
          >
            <div>
              <SidebarBotsNavEntry />
              <VirtualizedWorktreeViewport {...props} groupBy="none" />
            </div>
          </RecoverableRenderErrorBoundary>
        </TooltipProvider>
      )
    })
    expect(screen.queryByText('工作区列表出现错误')).toBeNull()

    // Toggle a project header group collapse and switch back to flattened repo view
    act(() => {
      rerender(
        <TooltipProvider>
          <RecoverableRenderErrorBoundary
            boundaryId="sidebar.worktrees"
            surface="sidebar"
            resetKey="workspaces"
            title="工作区列表出现错误"
            description="活动工作区保持打开状态，重试列表或切换视图。"
          >
            <div>
              <SidebarBotsNavEntry />
              <VirtualizedWorktreeViewport
                {...props}
                groupBy="repo"
                collapsedGroups={new Set(['repo:repo-b'])}
              />
            </div>
          </RecoverableRenderErrorBoundary>
        </TooltipProvider>
      )
    })
    expect(screen.queryByText('工作区列表出现错误')).toBeNull()
    expect(screen.getByText('Tavro')).toBeTruthy()

    // Click project header to trigger toggleGroup cleanly
    fireEvent.click(screen.getByText('Tavro'))
    expect(screen.queryByText('工作区列表出现错误')).toBeNull()

    consoleErrorSpy.mockRestore()
  })
})
