import { defineFixture } from '../../component-fixtures/component-fixture'
import { DraftAgentLaunchBarView, type DraftAgentWorkspaceChoice } from './DraftAgentLaunchBar'

const SAMPLE_WORKSPACES: readonly DraftAgentWorkspaceChoice[] = [
  { id: 'wt-main', displayName: 'feat-sidebar-folders', branchLabel: 'feat/sidebar-folders' },
  { id: 'wt-auth', displayName: 'tavro-github-signin', branchLabel: 'feat/tavro-auth' }
]

const noop = (): void => {}

export const deepSeekHarness = defineFixture({
  width: 760,
  render: () => (
    <div className="bg-background p-4">
      <DraftAgentLaunchBarView
        projectName="Dravion"
        repoIsGit
        codeMode="current-workspace"
        availableModes={['current-workspace', 'new-independent-task']}
        agent="dsh"
        availableAgents={['claude', 'codex', 'dsh']}
        workspaces={SAMPLE_WORKSPACES}
        targetWorktreeId="wt-main"
        parentWorktreeId={null}
        baseBranchLabel="main"
        onSelectMode={noop}
        onSelectAgent={noop}
        onSelectTargetWorktree={noop}
        onSelectParentWorktree={noop}
      />
    </div>
  )
})

export const gitProjectIndependent = defineFixture({
  width: 760,
  render: () => (
    <div className="bg-background p-4">
      <DraftAgentLaunchBarView
        projectName="Dravion"
        repoIsGit
        codeMode="new-independent-task"
        availableModes={[
          'current-workspace',
          'new-independent-task',
          'join-workspace',
          'new-child-workspace'
        ]}
        agent="claude"
        availableAgents={['claude', 'codex']}
        workspaces={SAMPLE_WORKSPACES}
        targetWorktreeId="wt-main"
        parentWorktreeId="wt-main"
        baseBranchLabel="main"
        onSelectMode={noop}
        onSelectAgent={noop}
        onSelectTargetWorktree={noop}
        onSelectParentWorktree={noop}
        onOpenExistingImmediately={noop}
        onOpenAdvanced={noop}
      />
    </div>
  )
})

export const childWorkspaceSolution = defineFixture({
  width: 760,
  render: () => (
    <div className="bg-background p-4">
      <DraftAgentLaunchBarView
        projectName="Dravion"
        repoIsGit
        codeMode="new-child-workspace"
        availableModes={[
          'current-workspace',
          'new-independent-task',
          'join-workspace',
          'new-child-workspace'
        ]}
        agent="codex"
        availableAgents={['claude', 'codex']}
        workspaces={SAMPLE_WORKSPACES}
        targetWorktreeId="wt-main"
        parentWorktreeId="wt-main"
        baseBranchLabel="feat/sidebar-folders"
        onSelectMode={noop}
        onSelectAgent={noop}
        onSelectTargetWorktree={noop}
        onSelectParentWorktree={noop}
        onOpenAdvanced={noop}
      />
    </div>
  )
})

export const folderProjectShared = defineFixture({
  width: 760,
  render: () => (
    <div className="bg-background p-4">
      <DraftAgentLaunchBarView
        projectName="design-notes"
        repoIsGit={false}
        codeMode="join-workspace"
        availableModes={['current-workspace', 'new-independent-task', 'join-workspace']}
        agent="claude"
        availableAgents={['claude', 'codex']}
        workspaces={[{ id: 'folder-1', displayName: 'design-notes', branchLabel: null }]}
        targetWorktreeId="folder-1"
        parentWorktreeId={null}
        baseBranchLabel={null}
        onSelectMode={noop}
        onSelectAgent={noop}
        onSelectTargetWorktree={noop}
        onSelectParentWorktree={noop}
        onOpenExistingImmediately={noop}
        onOpenAdvanced={noop}
      />
    </div>
  )
})
