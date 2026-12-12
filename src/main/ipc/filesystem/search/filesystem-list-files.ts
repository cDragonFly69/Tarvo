import { limitQuickOpenFilesBySerializedBytes } from '../../../../shared/quick-open/quick-open-transport-budget'
import { sep } from 'node:path'
import type { RuntimeStore as Store } from '../../../runtime/construction/runtime-store-contract'
import { resolveAuthorizedPath } from '../access/filesystem-auth'
import { resolveBundledRipgrepWslRouting } from '../../../ripgrep/bundled-ripgrep-wsl-routing'
import { getLocalGitOptionsForRegisteredWorktree } from '../../worktrees/local-worktree-runtime-options'
import {
  buildExcludePathPrefixes,
  buildRgArgsForQuickOpen
} from '../../../../shared/quick-open/quick-open-filter'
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
    const scan = (includeIgnored: boolean) =>
      runRustWorkspaceListFiles({
        authorizedRootPath,
        primaryArgs: primary,
        ignoredPassArgs: ignoredPass,
        includeIgnored,
        excludePathPrefixes,
        maxResults: pathFilter ? undefined : maxResults,
        maxSerializedBytes: pathFilter ? undefined : maxSerializedBytes,
        candidatePaths: options.candidatePaths,
        nameFilterTokens: options.nameFilterTokens,
        wslDistro,
        wslDistroForOutput,
        signal
      })
    const includeIgnored = options.includeIgnored !== false
    if (!pathFilter) {
      return (await scan(includeIgnored)).files
    }
    // Only legacy predicates need host filtering. Keep source files first for bounded scans.
    const twoPass =
      includeIgnored &&
      options.candidatePaths === undefined &&
      (maxResults !== undefined || maxSerializedBytes !== undefined)
    const files = (await scan(includeIgnored && !twoPass)).files.filter(pathFilter)
    if (twoPass && (maxResults === undefined || files.length < maxResults)) {
      const primary = new Set(files)
      for (const path of (await scan(true)).files) {
        if (!primary.has(path) && pathFilter(path)) {
          files.push(path)
          if (maxResults !== undefined && files.length >= maxResults) {
            break
          }
        }
      }
    }
    const capped = files.slice(0, maxResults)
    return maxSerializedBytes === undefined
      ? capped
      : limitQuickOpenFilesBySerializedBytes(capped, maxSerializedBytes)
  } catch (err) {
    listingCancellation.throwIfFileListingCancelled(signal)
    throw err instanceof RipgrepUnavailableError ? bundledRipgrepUnavailableError() : err
  }
}
