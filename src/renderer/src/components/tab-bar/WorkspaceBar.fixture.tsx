import { DndContext } from '@dnd-kit/core'
import { Folder } from 'lucide-react'
import { useAppStore } from '@/store'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { makeTabGroup, makeUnifiedTab } from '@/store/slices/tabs/tab-group.test-fixture'
import { makeTab } from '@/store/terminals/testing/terminal-tab.test-fixture'
import { stubBots } from '../../component-fixtures/fixture-bots'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { makeRepo, makeWorktree } from '../worktree-jump/worktree-jump-palette-test-fixtures'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { RightSidebarToggle } from '@/app-shell/chrome/RightSidebarToggle'
import TabGroupPanel from '../tab-group/TabGroupPanel'
import WorktreeCard from '../sidebar/workspace-card/surface/WorktreeCard'

const repo = { ...makeRepo(), displayName: 'Atlas' }
const worktreeId = 'repo-1::/repos/atlas'
const tree = makeWorktree(worktreeId, 'Atlas', { path: '/repos/atlas', hostId: 'local' })
const other = makeWorktree('repo-1::/repos/release', 'Release', {
  path: '/repos/release',
  hostId: 'local'
})
const titles = [
  'Review keyboard navigation',
  'Search across workspaces',
  'Update the release notes',
  'Check file previews',
  'Polish the welcome screen',
  'Run desktop tests'
]
const tabs = titles.map((title, index) =>
  makeTab({
    id: `tab-${index}`,
    worktreeId,
    title,
    customTitle: title,
    launchAgent: index % 2 ? 'claude' : 'codex'
  })
)
const single = makeTab({
  id: 'release',
  worktreeId: other.id,
  title: 'Review deployment plan',
  launchAgent: 'claude'
})
const unified = tabs.map((tab) =>
  makeUnifiedTab({
    id: tab.id,
    worktreeId,
    groupId: 'g',
    label: tab.title,
    executionHostId: 'local'
  })
)
const group = makeTabGroup({
  id: 'g',
  worktreeId,
  activeTabId: tabs[0].id,
  tabOrder: tabs.map((tab) => tab.id)
})
const now = Date.now()
function Scene() {
  const sidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const worktrees = useAppStore((s) => s.worktreesByRepo[repo.id])
  return (
    <ConfirmationDialogProvider>
      <DndContext>
        <div className="flex h-[480px] bg-background text-foreground">
          <div className="w-80 shrink-0 border-r border-border bg-worktree-sidebar px-2 text-worktree-sidebar-foreground">
            <div className="flex h-(--workspace-tab-row-height) items-center gap-2 px-3 text-sm font-medium">
              <Folder className="size-4" />
              {repo.displayName}
            </div>
            {worktrees.map((w) => (
              <WorktreeCard
                key={w.id}
                worktree={w}
                repo={repo}
                isActive={w.id === worktreeId}
                hideRepoBadge
                nativeDragEnabled={false}
              />
            ))}
          </div>
          <div className="relative flex min-w-0 flex-1">
            <TabGroupPanel
              groupId="g"
              worktreeId={worktreeId}
              isVisible
              isFocused
              hasSplitGroups={false}
              touchesRightEdge
              touchesLeftEdge
              reserveClosedExplorerToggleSpace
              reserveLeftTitlebarSpace={false}
            />
            {!sidebarOpen && (
              <div className="absolute right-0 top-0 flex h-(--workspace-tab-row-height) items-center">
                <RightSidebarToggle />
              </div>
            )}
          </div>
        </div>
      </DndContext>
    </ConfirmationDialogProvider>
  )
}
export const workspace = defineFixture({
  width: 1120,
  setup: () => stubBots([]),
  store: {
    repos: [repo],
    worktreesByRepo: { [repo.id]: [tree, other] },
    worktreeCardProperties: ['inline-agents'],
    activeWorktreeId: worktreeId,
    rightSidebarOpen: false,
    agentActivityDisplayMode: 'compact',
    tabsByWorktree: { [tree.id]: tabs, [other.id]: [single] },
    unifiedTabsByWorktree: { [tree.id]: unified },
    groupsByWorktree: { [tree.id]: [group] },
    agentStatusByPaneKey: acceptedAgentStatuses(
      [...tabs, single].map((tab, index) => {
        const paneKey = `${tab.id}:11111111-1111-4111-8111-111111111111`
        return [
          paneKey,
          {
            paneKey,
            worktreeId: tab.worktreeId,
            tabId: tab.id,
            agentType: tab.launchAgent ?? 'claude',
            prompt: tab.title,
            state: index === 0 ? 'working' : 'done',
            updatedAt: now,
            stateStartedAt: now - (index + 1) * 60000,
            stateHistory: []
          }
        ]
      })
    )
  },
  render: () => <Scene />
})
