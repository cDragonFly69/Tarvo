import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import { NativeChatComposerWorkspace } from './NativeChatComposerWorkspace'
import { nativeChatAppearanceStyle } from '../../appearance/native-chat-appearance-style'
import { useAppStore } from '@/store'

function workspaceFixture({
  branch = 'master',
  width = 640,
  hostId = 'local',
  folder = false,
  checkout = 'tavro',
  folderName = 'notes',
  machineName = '',
  fontSize
}: {
  branch?: string
  width?: number
  hostId?: 'local' | `runtime:${string}` | `ssh:${string}`
  folder?: boolean
  checkout?: string
  folderName?: string
  machineName?: string
  fontSize?: number
} = {}) {
  const workspacePath = folder ? `/preview/${folderName}` : `/preview/${checkout}`
  const repo: Repo = {
    id: 'composer-preview',
    path: workspacePath,
    displayName: folder ? folderName : checkout,
    badgeColor: '',
    addedAt: 1,
    kind: folder ? 'folder' : 'git',
    executionHostId: hostId
  }
  const workspace: Worktree = {
    id: `${repo.id}::${repo.path}`,
    repoId: repo.id,
    hostId,
    instanceId: 'composer-preview-instance',
    path: workspacePath,
    displayName: folder ? folderName : checkout,
    branch: folder ? '' : branch,
    head: folder ? '' : 'a1b2c3d4e5f6',
    isBare: false,
    isMainWorktree: true,
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1
  }
  return defineFixture({
    width,
    store: {
      repos: [repo],
      worktreesByRepo: { [repo.id]: [workspace] },
      unifiedTabsByWorktree: {
        [workspace.id]: [
          {
            id: 'composer-preview-tab',
            entityId: 'composer-preview-session',
            contentType: 'agent-session',
            agentSessionAgent: 'codex',
            worktreeId: workspace.id,
            groupId: 'preview',
            executionHostId: hostId,
            label: 'Chat',
            customLabel: null,
            color: null,
            sortOrder: 0,
            createdAt: 1
          }
        ]
      }
    },
    setup: () => {
      useAppStore.setState((state) => ({
        settings: { ...getDefaultSettings('/home/fixture'), ...state.settings, machineName }
      }))
    },
    render: () => (
      <div
        className="native-chat-appearance bg-background py-3"
        style={nativeChatAppearanceStyle(fontSize ? { nativeChatAppearance: { fontSize } } : {})}
      >
        <NativeChatComposerWorkspace
          terminalTabId="composer-preview-tab"
          contextUsage={{
            usedTokens: 25000,
            windowTokens: 100000,
            percentage: 25,
            estimated: false,
            rows: []
          }}
        />
      </div>
    ),
    interact: (frame) => {
      if (machineName) {
        const machine = frame.querySelector<HTMLElement>(`[title="${machineName}"]`)
        if (!machine || machine.getBoundingClientRect().width === 0) {
          throw new Error('The machine context must be visible')
        }
      }
      const identityButtons = frame.querySelectorAll<HTMLButtonElement>(
        '[data-project-folder-indicator]'
      )
      if (identityButtons.length !== 1) {
        throw new Error('The footer must render exactly one workspace identity control')
      }
      if (frame.querySelector('[aria-label^="Switch branch:"]')) {
        throw new Error('The footer must not render a separate branch picker')
      }
      const identityButton = identityButtons[0]
      const expectedName = folder ? folderName : checkout
      const identityLabel = identityButton.querySelector('span')
      if (!identityLabel || identityLabel.textContent?.trim() !== expectedName) {
        throw new Error('The footer must show one concise workspace name')
      }
      const expectedTitle = folder
        ? `/preview/${folderName}`
        : branch
          ? `/preview/${checkout} · ${branch}`
          : `/preview/${checkout} · Detached HEAD at a1b2c3d. You are viewing a commit, not a branch.`
      if (identityButton.title !== expectedTitle) {
        throw new Error(`The workspace hover hint must show the full location and branch`)
      }
      const row = identityButton.closest<HTMLElement>('[class~="@container"]')
      if (
        !row ||
        identityButton.getBoundingClientRect().right > row.getBoundingClientRect().right + 1
      ) {
        throw new Error('The workspace identity control must fit inside the composer footer')
      }
      if (
        frame.querySelector('[aria-label^="Copy main"]') ||
        frame.querySelector('[aria-label^="Copy master"]')
      ) {
        throw new Error('The footer must not render a second copyable branch control')
      }
      if (
        expectedName.length > 16 &&
        width === 260 &&
        identityLabel.scrollWidth <= identityLabel.clientWidth
      ) {
        throw new Error('A long workspace name must truncate in a narrow composer')
      }
      // Freeze the primitive's hover colours for a deterministic hover preview.
      identityButton.style.backgroundColor = frame.closest('.dark')
        ? 'color-mix(in srgb, var(--accent) 50%, transparent)'
        : 'var(--accent)'
      identityButton.style.color = 'var(--accent-foreground)'
    }
  })
}

export const shortBranch = workspaceFixture()
export const longBranch = workspaceFixture({
  branch: 'feature/keep-the-composer-branch-button-within-a-narrow-pane'
})
export const narrowBranch = workspaceFixture({
  branch: 'feature/keep-the-composer-branch-button-within-a-narrow-pane',
  width: 260
})
export const constrainedLongBranch = workspaceFixture({
  branch:
    'feature/keep-the-composer-branch-button-within-a-narrow-pane-and-preserve-the-workspace-label',
  width: 440
})
export const largeTextContext = workspaceFixture({
  width: 584,
  fontSize: 20,
  checkout: 'workspace-with-a-long-checkout-name',
  machineName: 'Brennans-development-machine-with-a-long-name'
})
export const longCheckout = workspaceFixture({
  checkout: 'feature-keep-the-composer-branch-button-within-a-narrow-pane'
})
export const largeTextLongBranch = workspaceFixture({
  width: 584,
  fontSize: 20,
  branch: 'feature/keep-the-composer-branch-button-within-a-narrow-pane',
  checkout: 'workspace-with-a-long-checkout-name',
  machineName: 'Brennans-development-machine-with-a-long-name'
})
export const remoteBranch = workspaceFixture({ hostId: 'runtime:preview-server' })
export const sshBranch = workspaceFixture({ hostId: 'ssh:preview-server' })
export const detachedCommit = workspaceFixture({ branch: '' })
export const dragonflyMachine = workspaceFixture({
  width: 720,
  checkout: 'Tavro',
  branch: 'main',
  machineName: 'DragonFly的MacBook Pro'
})
export const dragonflyFolder = workspaceFixture({
  width: 720,
  folder: true,
  folderName: 'notes',
  machineName: 'DragonFly的MacBook Pro'
})
export const dragonflyNarrow = workspaceFixture({
  width: 300,
  checkout: 'Tavro',
  branch: 'main',
  machineName: 'DragonFly的MacBook Pro'
})
export const folderWorkspace = workspaceFixture({ folder: true, width: 320 })
export const narrowLongFolder = workspaceFixture({
  folder: true,
  width: 260,
  folderName: 'quarterly-planning-notes-and-research-for-the-design-team'
})
