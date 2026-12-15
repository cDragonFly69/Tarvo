import { describe, expect, it } from 'vitest'
import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import { canHydrateSessionBeforeWorktreeRefresh } from './startup-worktree-refresh-deferral'

const WORKTREE_ID = 'repo::/workspace'

function session(overrides: Partial<WorkspaceSessionState> = {}): WorkspaceSessionState {
  return {
    activeRepoId: 'repo',
    activeWorktreeId: WORKTREE_ID,
    tabsByWorktree: { [WORKTREE_ID]: [] },
    ...overrides
  } as WorkspaceSessionState
}

describe('startup hydration worktree refresh deferral', () => {
  it('allows hydrating first when the active persisted worktree is known and not disproved', () => {
    expect(
      canHydrateSessionBeforeWorktreeRefresh(session(), {
        repos: [{ id: 'repo' }],
        worktreesByRepo: {}
      })
    ).toBe(true)
    expect(
      canHydrateSessionBeforeWorktreeRefresh(session(), {
        repos: [{ id: 'repo' }],
        worktreesByRepo: { repo: [{ id: WORKTREE_ID }] }
      })
    ).toBe(true)
  })

  it('waits for the refresh when the catalog could reject the persisted worktree', () => {
    expect(
      canHydrateSessionBeforeWorktreeRefresh(session({ activeWorktreeId: null }), {
        repos: [{ id: 'repo' }],
        worktreesByRepo: {}
      })
    ).toBe(false)
    expect(
      canHydrateSessionBeforeWorktreeRefresh(session(), {
        repos: [{ id: 'repo' }],
        worktreesByRepo: { repo: [{ id: 'repo::/other' }] }
      })
    ).toBe(false)
    expect(
      canHydrateSessionBeforeWorktreeRefresh(session(), {
        repos: [{ id: 'repo' }],
        worktreesByRepo: {},
        detectedWorktreesByRepo: { repo: { authoritative: true } }
      })
    ).toBe(false)
  })
})
