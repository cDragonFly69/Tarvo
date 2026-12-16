// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { useVisibleSidebarWorktrees } from './use-visible-worktrees'

vi.mock('@/components/bots/use-bot-listed-worktree-identities', () => ({
  useBotListedWorktreeIdentities: () => new Set(['local|wt-handover'])
}))

const repo = {
  id: 'repo-a',
  path: '/workspace/repo-a',
  displayName: 'repo-a',
  badgeColor: '#737373',
  addedAt: 1,
  kind: 'git'
} as Repo

const handedOver = {
  id: 'wt-handover',
  hostId: 'local',
  repoId: 'repo-a',
  path: '/workspace/repo-a',
  branch: 'handover',
  displayName: 'Handed over',
  isMainWorktree: false,
  isPinned: false,
  isArchived: false,
  isUnread: false,
  sortOrder: 0,
  lastActivityAt: 100
} as Worktree

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('useVisibleSidebarWorktrees bot handover visibility', () => {
  it('keeps a bot-listed handed-over workspace in the project listing', () => {
    useAppStore.setState({
      worktreesByRepo: { 'repo-a': [handedOver] },
      repos: [repo],
      agentStatusEpoch: 0
    })
    const { result } = renderHook(() =>
      useVisibleSidebarWorktrees({
        filterState: {
          showSleepingWorkspaces: true,
          filterRepoIds: [],
          hideDefaultBranchWorkspace: false,
          hideAutomationGeneratedWorkspaces: false,
          hideCliCreatedWorkspaces: false,
          hideDetachedHeadWorkspaces: false,
          hideWorkspacesFromOtherDevices: false,
          alwaysShowDefaultBranchWorkspace: true,
          visibleWorkspaceHostIds: null,
          workspaceHostScope: 'all'
        },
        sortBy: 'recent',
        sortedIds: ['local|wt-handover'],
        repoMap: new Map([['repo-a', repo]]),
        worktreeLineageById: {},
        defaultHostId: 'local',
        agentSendTargetWorktreeId: null
      })
    )
    expect(result.current.visibleWorktrees.map((worktree) => worktree.id)).toEqual(['wt-handover'])
  })
})
