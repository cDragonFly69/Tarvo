import { beforeEach, describe, expect, it, vi } from 'vitest'

const handleMock = vi.fn()
const resolveRegisteredWorktreePathMock = vi.fn()
const readGitPipelineSnapshotMock = vi.fn()

vi.mock('electron', () => ({
  ipcMain: {
    handle: (...args: unknown[]) => handleMock(...args)
  }
}))

vi.mock('../../worktrees/removal/registered-worktree-roots-cache', () => ({
  resolveRegisteredWorktreePath: (...args: unknown[]) => resolveRegisteredWorktreePathMock(...args)
}))

vi.mock('../../../git/git-pipeline-client', () => ({
  readGitPipelineSnapshot: (...args: unknown[]) => readGitPipelineSnapshotMock(...args)
}))

vi.mock('../../../github/client/lookup/get-pr-for-branch', () => ({
  getPRForBranch: vi.fn().mockResolvedValue(null)
}))

import { registerFilesystemGitPipelineHandlers } from './filesystem-git-pipeline-handlers'

describe('registerFilesystemGitPipelineHandlers', () => {
  let handler: ((event: unknown, args: Record<string, unknown>) => Promise<unknown>) | undefined

  beforeEach(() => {
    handleMock.mockReset()
    resolveRegisteredWorktreePathMock.mockReset()
    readGitPipelineSnapshotMock.mockReset()
    registerFilesystemGitPipelineHandlers({ store: {} as never } as never)
    const entry = handleMock.mock.calls.find(([channel]) => channel === 'git:getPipelineSnapshot')
    handler = entry?.[1] as typeof handler
  })

  it('returns a clean non-git snapshot instead of throwing Access denied for unregistered folder workspaces', async () => {
    resolveRegisteredWorktreePathMock.mockRejectedValue(
      new Error('Access denied: unknown repository or worktree path')
    )
    const result = await handler?.({}, { worktreePath: '/Users/example/.tavro/bots/rust' })
    expect(readGitPipelineSnapshotMock).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      branch: '',
      unavailableReason: 'not-git',
      changes: [],
      commits: [],
      pullRequest: null
    })
  })

  it('returns a clean non-git snapshot when git reports the directory is not a repository', async () => {
    resolveRegisteredWorktreePathMock.mockResolvedValue('/Users/example/plain-folder')
    readGitPipelineSnapshotMock.mockRejectedValue(
      new Error('fatal: not a git repository (or any of the parent directories): .git')
    )
    const result = await handler?.({}, { worktreePath: '/Users/example/plain-folder' })
    expect(result).toMatchObject({
      branch: '',
      unavailableReason: 'not-git',
      pullRequest: null
    })
  })
})
