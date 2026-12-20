import { sep } from 'node:path'
import type { RuntimeStore as Store } from '../../../runtime/construction/runtime-store-contract'
import { resolveAuthorizedPath } from '../access/filesystem-auth'
import { resolveBundledRipgrepWslRouting } from '../../../ripgrep/bundled-ripgrep-wsl-routing'
import { getLocalGitOptionsForRegisteredWorktree } from '../../worktrees/local-worktree-runtime-options'
import {
  buildExcludePathPrefixes,
  buildRgArgsForQuickOpen
} from '../../../../shared/quick-open/quick-open-filter'
import { limitQuickOpenFilesBySerializedBytes } from '../../../../shared/quick-open/quick-open-transport-budget'
import { bundledRipgrepUnavailableError } from '../../../ripgrep/bundled-ripgrep-path'
import { RipgrepUnavailableError } from '../../../../shared/ripgrep/ripgrep-process-availability'
import * as listingCancellation from '../../../../shared/file-listing/file-listing-cancellation'
import { runRustWorkspaceListFiles } from './rust-workspace-list-files'

export async function listQuickOpenFiles(
  rootPath: string,
  store: Store,
  excludePaths?: string[],
  signal?: AbortSignal,
  maxResults?: number,
  maxSerializedBytes?: number,
  /** Applied before `maxResults`, so the cap counts matches rather than scanned files. */
  pathFilter?: (relativePath: string) => boolean,
  options: {
    includeIgnored?: boolean
    followSymlinks?: boolean
    candidatePaths?: string[]
    nameFilterTokens?: string[]
  } = {}
): Promise<string[]> {
  listingCancellation.throwIfFileListingCancelled(signal)
  const authorizedRootPath = await resolveAuthorizedPath(rootPath, store)
  const { wslDistro, wslDistroForOutput } = resolveBundledRipgrepWslRouting(
    authorizedRootPath,
    getLocalGitOptionsForRegisteredWorktree(store, rootPath, authorizedRootPath).wslDistro,
    { followSymlinks: options.followSymlinks }
  )

  // Exclude nested linked worktrees so listing the main repo root cannot traverse every checkout.
  const excludePathPrefixes = [
    ...new Set([
      ...buildExcludePathPrefixes(rootPath, excludePaths),
      ...buildExcludePathPrefixes(authorizedRootPath, excludePaths)
    ])
  ]

  // WSL rg may emit absolute Linux paths; distro identity comes from UNC paths or project runtime.
  const { primary, ignoredPass } = buildRgArgsForQuickOpen({
    // Use a relative search root so root-relative exclusion globs prune traversal instead of only filtering output.
    searchRoot: '.',
    followSymlinks: options.followSymlinks,
    excludePathPrefixes,
    // Normalize Windows output to forward slashes.
    forceSlashSeparator: sep === '\\'
  })

  try {
    const response = await runRustWorkspaceListFiles({
      authorizedRootPath,
      primaryArgs: primary,
      ignoredPassArgs: ignoredPass,
      includeIgnored: options.includeIgnored !== false,
      excludePathPrefixes,
      // When a custom JS pathFilter is provided, let Rust collect unfiltered then apply JS filter and caps.
      maxResults: pathFilter ? undefined : maxResults,
      maxSerializedBytes: pathFilter ? undefined : maxSerializedBytes,
      candidatePaths: options.candidatePaths,
      nameFilterTokens: options.nameFilterTokens,
      wslDistro,
      wslDistroForOutput,
      signal
    })
    const filtered = pathFilter ? response.files.filter(pathFilter) : response.files
    const capped = maxResults === undefined ? filtered : filtered.slice(0, maxResults)
    return maxSerializedBytes === undefined
      ? capped
      : limitQuickOpenFilesBySerializedBytes(capped, maxSerializedBytes)
  } catch (err) {
    throw err instanceof RipgrepUnavailableError ? bundledRipgrepUnavailableError() : err
  }
}
