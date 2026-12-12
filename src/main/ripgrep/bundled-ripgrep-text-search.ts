import type { ChildProcess } from 'node:child_process'
import type { SearchOptions, SearchResult } from '../../shared/file-search/code-search-types'
import { runRustWorkspaceTextSearch } from './rust-workspace-text-search'

export function runBundledRipgrepTextSearch({
  options,
  rootPath,
  resultRootPath,
  wslDistro,
  wslDistroForOutput,
  signal,
  onSpawn
}: {
  options: SearchOptions
  rootPath: string
  resultRootPath: string
  wslDistro?: string
  wslDistroForOutput?: string
  signal?: AbortSignal
  onSpawn: (child: ChildProcess) => () => void
}): Promise<SearchResult> {
  // IPC supersedes searches by killing the registered rg process directly.
  return runRustWorkspaceTextSearch({
    hostManaged: true,
    options,
    rootPath,
    resultRootPath,
    wslDistro,
    wslDistroForOutput,
    signal,
    onSpawn
  })
}
