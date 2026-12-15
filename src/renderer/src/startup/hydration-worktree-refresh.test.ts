// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { refreshHydrationWorktreesForRepos } from './hydration-worktree-refresh'

afterEach(() => {
  vi.restoreAllMocks()
})

function installWindowApi(onBarrier?: () => void) {
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      app: {
        awaitGitEnvironmentStartupBarrier: vi.fn(async () => {
          onBarrier?.()
        }),
        startupDiagnostic: vi.fn(() => Promise.resolve())
      }
    }
  })
}

describe('hydration worktree refresh cancellation', () => {
  it('does not dispatch Git worktree fetches when cancelled after the shell barrier', async () => {
    let cancelled = false
    installWindowApi(() => {
      cancelled = true
    })
    const fetchWorktrees = vi.fn(async () => true)
    await refreshHydrationWorktreesForRepos({
      repos: [{ id: 'repo' } as never],
      actions: { fetchWorktrees: fetchWorktrees as never },
      isCancelled: () => cancelled
    })
    expect(fetchWorktrees).not.toHaveBeenCalled()
  })

  it('fetching still runs when the startup chain is active', async () => {
    installWindowApi()
    const fetchWorktrees = vi.fn(async () => true)
    await refreshHydrationWorktreesForRepos({
      repos: [{ id: 'repo' } as never],
      actions: { fetchWorktrees: fetchWorktrees as never },
      isCancelled: () => false
    })
    expect(fetchWorktrees).toHaveBeenCalledWith('repo', { executionHostId: 'local' })
  })
})
