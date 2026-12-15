import type { StartupActions } from '../app-shell/startup/startup-actions-selector'
import type { Repo } from '../../../shared/repository/repo-types'
import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import { mapWithConcurrency } from '../../../shared/concurrency/map-with-concurrency'
import { WORKTREE_REFRESH_CONCURRENCY } from '../store/slices/worktrees/listing/worktree-slice-constants'
import { timeRendererStartupStep } from './startup-diagnostics'

/** Refreshes hydrated repos' worktrees; cancellation after the shell barrier must skip Git work. */
export async function refreshHydrationWorktreesForRepos(args: {
  repos: readonly Repo[]
  actions: Pick<StartupActions, 'fetchWorktrees'>
  isCancelled: () => boolean
}): Promise<void> {
  await timeRendererStartupStep('git-environment-barrier-await', () =>
    window.api.app.awaitGitEnvironmentStartupBarrier()
  )
  if (args.isCancelled()) {
    return
  }
  await timeRendererStartupStep('fetch-hydration-worktrees', () =>
    mapWithConcurrency(args.repos, WORKTREE_REFRESH_CONCURRENCY, (repo) =>
      args.actions.fetchWorktrees(repo.id, {
        executionHostId: getRepoExecutionHostId(repo)
      })
    )
  )
}
