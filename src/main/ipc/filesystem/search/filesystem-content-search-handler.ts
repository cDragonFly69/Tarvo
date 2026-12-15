import { ipcMain } from 'electron'
import type { SearchOptions, SearchResult } from '../../../../shared/file-search/code-search-types'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../../shared/concurrency/abort-signal-reason'
import { resolveBundledRipgrepWslRouting } from '../../../ripgrep/bundled-ripgrep-wsl-routing'
import { SshHostNotServedError } from '../../../providers/ssh-host-not-served-error'
import { resolveDesktopAuthorizedPath } from '../access/local-file-access-resolution'
import { createSenderScopedRequestCancellations } from '../../renderer-requests/sender-scoped-request-cancellation'
import { stopBundledRipgrep } from '../../../ripgrep/bundled-ripgrep-stop'
import { runRustWorkspaceTextSearch } from '../../../ripgrep/rust-workspace-text-search'
import { getLocalGitOptionsForRegisteredWorktree } from '../../worktrees/local-worktree-runtime-options'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'

export function registerFilesystemContentSearchHandler(context: FilesystemHandlerContext): void {
  const { store, activeTextSearches } = context
  const searches = createSenderScopedRequestCancellations()
  const pendingStarts = new Map<string, AbortController>()
  ipcMain.handle('fs:cancelSearch', (event, args: { requestToken: string }) => {
    searches.cancel(event, args.requestToken)
  })

  ipcMain.handle(
    'fs:search',
    async (
      event,
      args: SearchOptions & { connectionId?: string; requestToken?: string }
    ): Promise<SearchResult> => {
      const controller = searches.begin(event, args.requestToken)
      const signal = controller?.signal
      let releasePending: (() => void) | undefined
      const { requestToken: _requestToken, connectionId: _connectionId, ...options } = args
      try {
        throwIfSignalAborted(signal)
        if (args.connectionId) {
          throw new SshHostNotServedError(args.connectionId)
        }
        const rootPath = await waitForPromiseWithSignal(
          resolveDesktopAuthorizedPath(args.rootPath, store),
          signal
        )
        throwIfSignalAborted(signal)
        const localGitOptions = getLocalGitOptionsForRegisteredWorktree(
          store,
          args.rootPath,
          rootPath
        )
        const searchKey = `${event.sender.id}:${rootPath}`
        const { wslDistro, wslDistroForOutput } = resolveBundledRipgrepWslRouting(
          rootPath,
          localGitOptions.wslDistro
        )

        // Claim the authorized root before the async rg lookup. Once spawned,
        // the child map takes over and keeps the existing partial-result semantics.
        const start = controller ?? new AbortController()
        const previousStart = pendingStarts.get(searchKey)
        pendingStarts.set(searchKey, start)
        releasePending = () => {
          if (pendingStarts.get(searchKey) === start) {
            pendingStarts.delete(searchKey)
          }
        }
        previousStart?.abort()

        const previousChild = activeTextSearches.get(searchKey)
        if (previousChild) {
          stopBundledRipgrep(previousChild, Boolean(wslDistroForOutput))
        }
        return await runRustWorkspaceTextSearch({
          // The desktop registry cancels the rg child directly; tavrod keeps the provider path.
          hostManaged: true,
          options,
          rootPath,
          resultRootPath: args.rootPath,
          wslDistro,
          wslDistroForOutput,
          signal: start.signal,
          onSpawn: (child) => {
            throwIfSignalAborted(start.signal)
            releasePending?.()
            activeTextSearches.set(searchKey, child)
            return () => {
              if (activeTextSearches.get(searchKey) === child) {
                activeTextSearches.delete(searchKey)
              }
            }
          }
        })
      } finally {
        releasePending?.()
        searches.finish(event, args.requestToken, controller)
      }
    }
  )
}
