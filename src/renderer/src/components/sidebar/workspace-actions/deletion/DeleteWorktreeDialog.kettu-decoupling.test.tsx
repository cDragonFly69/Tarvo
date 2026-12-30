// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { SidebarTavroAccountMenu } from '../../chrome/SidebarTavroAccountMenu'
import DeleteWorktreeDialog from './DeleteWorktreeDialog'

const closeWorktreeAgentTabSpy = vi.hoisted(() => vi.fn())
const runWorktreeDeletesInParallelSpy = vi.hoisted(() => vi.fn().mockResolvedValue([]))

vi.mock('../../workspace-card/activity/close-worktree-agent-tab', () => ({
  closeWorktreeAgentTab: closeWorktreeAgentTabSpy
}))

vi.mock('./worktree-delete-execution', () => ({
  runWorktreeDeletesInParallel: runWorktreeDeletesInParallelSpy
}))

const FEATURE_WORKTREE = {
  id: 'repo-1::/tmp/repo-wt',
  repoId: 'repo-1',
  path: '/tmp/repo-wt',
  head: 'abc123',
  branch: 'refs/heads/fix-broadcast-ip-dns-guard',
  isBare: false,
  isMainWorktree: false,
  displayName: 'fix-broadcast-ip-dns-guard',
  comment: '',
  linkedIssue: null,
  linkedLinearIssue: null,
  linkedPR: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1_700_000_000_000
} as unknown as Worktree

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('Kettu-style decoupled session close & branch-preserving worktree deletion', () => {
  it('omits the bottom-left proxy globe icon beside settings in SidebarTavroAccountMenu', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarTavroAccountMenu />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-proxy-status]')).toBeNull()
    expect(container.querySelector('[data-sidebar-settings-button]')).not.toBeNull()
  })

  it('offers Close session only and Delete worktree only (preserving branch) when closing an isolated worktree session', () => {
    useAppStore.setState({
      repos: [
        {
          id: 'repo-1',
          path: '/tmp/repo',
          displayName: 'Tavro',
          badgeColor: '#000',
          addedAt: 1
        }
      ],
      worktreesByRepo: { 'repo-1': [FEATURE_WORKTREE] },
      activeModal: 'delete-worktree',
      modalData: {
        worktreeId: FEATURE_WORKTREE.id,
        worktreeDeleteIdentities: [
          { id: FEATURE_WORKTREE.id, instanceId: undefined, hostId: undefined }
        ],
        sessionToClose: { tabId: 'tab-1', paneKey: 'pane-1' }
      }
    } as never)

    render(<DeleteWorktreeDialog />)

    const closeOnlyBtn = document.querySelector<HTMLButtonElement>(
      '[data-delete-dialog-close-session-only]'
    )
    const keepBranchBtn = document.querySelector<HTMLButtonElement>(
      '[data-delete-dialog-keep-branch]'
    )
    expect(closeOnlyBtn).not.toBeNull()
    expect(keepBranchBtn).not.toBeNull()

    act(() => {
      fireEvent.click(closeOnlyBtn!)
    })
    expect(closeWorktreeAgentTabSpy).toHaveBeenCalledWith(FEATURE_WORKTREE, 'tab-1', 'pane-1')
    expect(runWorktreeDeletesInParallelSpy).not.toHaveBeenCalled()
  })

  it('passes deleteBranch: false when clicking Delete worktree only', () => {
    useAppStore.setState({
      repos: [
        {
          id: 'repo-1',
          path: '/tmp/repo',
          displayName: 'Tavro',
          badgeColor: '#000',
          addedAt: 1
        }
      ],
      worktreesByRepo: { 'repo-1': [FEATURE_WORKTREE] },
      activeModal: 'delete-worktree',
      modalData: {
        worktreeId: FEATURE_WORKTREE.id,
        worktreeDeleteIdentities: [
          { id: FEATURE_WORKTREE.id, instanceId: undefined, hostId: undefined }
        ]
      }
    } as never)

    render(<DeleteWorktreeDialog />)

    const keepBranchBtn = screen.getByRole('button', { name: 'Delete worktree only' })
    act(() => {
      fireEvent.click(keepBranchBtn)
    })

    expect(runWorktreeDeletesInParallelSpy).toHaveBeenCalledTimes(1)
    expect(runWorktreeDeletesInParallelSpy.mock.calls[0]?.[1]).toMatchObject({
      deleteBranch: false
    })
  })
})
