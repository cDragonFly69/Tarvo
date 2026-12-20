import { sep } from 'node:path'
import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { fileListingCancellationError } from '../../../../shared/file-listing/file-listing-cancellation'
import {
  buildExcludePathPrefixes,
  buildRgArgsForQuickOpen
} from '../../../../shared/quick-open/quick-open-filter'
import { isQuickOpenQueryTooLarge } from '../../../../shared/quick-open/quick-open-path-search'
import {
  RipgrepLaunchFailureError,
  RipgrepUnavailableError
} from '../../../../shared/ripgrep/ripgrep-process-availability'
import { resolveBundledRipgrepWslRouting } from '../../../ripgrep/bundled-ripgrep-wsl-routing'
import { resolveAuthorizedPath } from '../access/filesystem-auth'
import { getLocalGitOptionsForRegisteredWorktree } from '../../worktrees/local-worktree-runtime-options'
import { bundledRipgrepUnavailableError } from '../../../ripgrep/bundled-ripgrep-path'
import { runRustWorkspacePathSearch } from './rust-workspace-path-search'

export type QuickOpenFilePathSearchResult = {
  paths: string[]
  totalCount: number
  truncated: boolean
}

export async function searchQuickOpenFilePaths(
  rootPath: string,
  store: RuntimeStore,
  args: {
    includeIgnored?: boolean
    followSymlinks?: boolean
    query: string
    limit: number
    excludePaths?: string[]
    signal?: AbortSignal
  }
): Promise<QuickOpenFilePathSearchResult> {
  if (args.limit <= 0 || !args.query.trim() || isQuickOpenQueryTooLarge(args.query)) {
    return { paths: [], totalCount: 0, truncated: false }
  }
  const authorizedRootPath = await resolveAuthorizedPath(rootPath, store)
  const localGitOptions = getLocalGitOptionsForRegisteredWorktree(
    store,
    rootPath,
    authorizedRootPath
  )
  const { wslDistro, wslDistroForOutput } = resolveBundledRipgrepWslRouting(
    authorizedRootPath,
    localGitOptions.wslDistro,
    { followSymlinks: args.followSymlinks }
  )

  const excludePathPrefixes = [
    ...new Set([
      ...buildExcludePathPrefixes(rootPath, args.excludePaths),
      ...buildExcludePathPrefixes(authorizedRootPath, args.excludePaths)
    ])
  ]
  const { primary, ignoredPass } = buildRgArgsForQuickOpen({
    searchRoot: '.',
    followSymlinks: args.followSymlinks,
    excludePathPrefixes,
    forceSlashSeparator: sep === '\\'
  })
  const rgArgs = args.includeIgnored === false ? primary : ignoredPass

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await runRustWorkspacePathSearch({
        rgArgs,
        authorizedRootPath,
        query: args.query,
        limit: args.limit,
        excludePathPrefixes,
        wslDistro,
        wslDistroForOutput,
        signal: args.signal
      })
    } catch (error) {
      if (error instanceof RipgrepUnavailableError) {
        throw bundledRipgrepUnavailableError()
      }
      // Superseding aborts still owe cancellation after a scan rejection.
      if (args.signal?.aborted) {
        throw fileListingCancellationError(args.signal)
      }
      // Retry transient fork/exec pressure so Quick Open need not wait for another query.
      if (!(error instanceof RipgrepLaunchFailureError) || attempt > 0) {
        throw error
      }
    }
  }
  throw new Error('unreachable Quick Open retry state')
}
