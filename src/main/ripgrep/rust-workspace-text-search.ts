import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcess } from 'node:child_process'
import {
  abortSignalReason,
  throwIfSignalAborted
} from '../../shared/concurrency/abort-signal-reason'
import type {
  SearchFileResult,
  SearchOptions,
  SearchResult
} from '../../shared/file-search/code-search-types'
import {
  buildRgArgs,
  DEFAULT_SEARCH_MAX_RESULTS,
  SEARCH_TIMEOUT_MS
} from '../../shared/file-search/text-search'
import { ripgrepMissingCwdError } from '../../shared/ripgrep/ripgrep-process-availability'
import { runLocalRustWorkspaceCommand } from '../ipc/filesystem/search/rust-workspace-command-client'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import { bundledRipgrepCommand, bundledRipgrepUnavailableError } from './bundled-ripgrep-path'
import { runWslPipedTextSearch } from './rust-workspace-text-search-wsl'

// NTFS permits POSIX-created names/types Windows rg cannot open (1/2/1920); skip them without truncating the search.
const WINDOWS_UNOPENABLE_PATH_OS_ERRORS = [1, 2, 1920] as const
export const MAX_TEXT_SEARCH_RESPONSE_BYTES = 16 * 1024 * 1024

export type RustWorkspaceTextSearchParams = {
  options: SearchOptions
  rootPath: string
  resultRootPath: string
  wslDistro?: string
  wslDistroForOutput?: string
  signal?: AbortSignal
  onSpawn: (child: ChildProcess) => () => void
  timeoutMs?: number
  executable?: string
  rgProgram?: string
  spawn?: PipedProcessSpawner
}

type RustTextSearchFailureKind =
  | 'invalid_request'
  | 'missing_cwd'
  | 'unavailable'
  | 'transient_spawn'
  | 'spawn_failed'
  | 'cancelled'
  | 'search_failed'

const TEXT_SEARCH_FAILURE_KINDS: ReadonlySet<string> = new Set([
  'invalid_request',
  'missing_cwd',
  'unavailable',
  'transient_spawn',
  'spawn_failed',
  'cancelled',
  'search_failed'
])

function mapTextSearchFailure(
  kind: RustTextSearchFailureKind,
  message: string,
  rootPath: string,
  signal?: AbortSignal
): Error {
  switch (kind) {
    case 'unavailable':
      return bundledRipgrepUnavailableError()
    case 'missing_cwd':
      return ripgrepMissingCwdError(rootPath)
    case 'cancelled':
      return signal ? abortSignalReason(signal) : new Error(message)
    case 'transient_spawn':
    case 'invalid_request':
    case 'spawn_failed':
    case 'search_failed':
      return new Error(message)
  }
}

function isRustTextSearchFailureKind(value: unknown): value is RustTextSearchFailureKind {
  return typeof value === 'string' && TEXT_SEARCH_FAILURE_KINDS.has(value)
}

function isSearchFileResultEntry(value: unknown): value is SearchFileResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    'filePath' in value &&
    typeof value.filePath === 'string' &&
    'relativePath' in value &&
    typeof value.relativePath === 'string' &&
    'matches' in value &&
    Array.isArray(value.matches)
  )
}

export function parseRustTextSearchResponse(
  rawStdout: Buffer,
  rootPath: string,
  signal?: AbortSignal
): SearchResult {
  const text = rawStdout.toString('utf8').trim()
  if (!text) {
    throw new Error('Rust workspace text search produced empty output')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Rust workspace text search produced malformed JSON')
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Rust workspace text search produced an invalid response envelope')
  }
  const status = 'status' in parsed ? parsed.status : undefined
  if (status === 'ok') {
    const files = 'files' in parsed ? parsed.files : undefined
    const totalMatches = 'totalMatches' in parsed ? parsed.totalMatches : undefined
    const truncated = 'truncated' in parsed ? parsed.truncated : undefined
    if (
      !Array.isArray(files) ||
      !files.every(isSearchFileResultEntry) ||
      typeof totalMatches !== 'number' ||
      typeof truncated !== 'boolean'
    ) {
      throw new Error('Rust workspace text search produced an invalid success payload')
    }
    return {
      files,
      totalMatches,
      truncated
    }
  }
  if (status === 'error') {
    const kind = 'kind' in parsed ? parsed.kind : undefined
    const message = 'message' in parsed ? parsed.message : undefined
    if (!isRustTextSearchFailureKind(kind) || typeof message !== 'string') {
      throw new Error('Rust workspace text search produced an invalid error payload')
    }
    throw mapTextSearchFailure(kind, message, rootPath, signal)
  }
  throw new Error('Rust workspace text search produced an unknown response status')
}

export function runRustWorkspaceTextSearch(
  params: RustWorkspaceTextSearchParams
): Promise<SearchResult> {
  throwIfSignalAborted(params.signal)
  const maxResults = Math.max(
    1,
    Math.min(params.options.maxResults ?? DEFAULT_SEARCH_MAX_RESULTS, DEFAULT_SEARCH_MAX_RESULTS)
  )
  const rgArgs = buildRgArgs(params.options.query, '.', params.options)
  if (params.wslDistro || params.wslDistroForOutput) {
    return runWslPipedTextSearch(params, rgArgs, maxResults)
  }
  const timeoutMs = params.timeoutMs ?? SEARCH_TIMEOUT_MS
  const skippablePathOsErrors =
    process.platform === 'win32' && !params.wslDistroForOutput
      ? [...WINDOWS_UNOPENABLE_PATH_OS_ERRORS]
      : []
  return runLocalRustWorkspaceCommand({
    subcommand: 'workspace-search-text',
    label: 'Rust workspace text search',
    executable: params.executable ?? resolveRustRuntimePath(),
    request: {
      rootPath: params.rootPath,
      resultRootPath: params.resultRootPath,
      maxResults,
      wslDistroForOutput: params.wslDistroForOutput,
      skippablePathOsErrors,
      timeoutMs,
      source: {
        kind: 'rg',
        program: params.rgProgram ?? bundledRipgrepCommand({ wsl: false }),
        args: rgArgs,
        waitForCancelOnStdin: true
      }
    },
    maxResponseBytes: MAX_TEXT_SEARCH_RESPONSE_BYTES,
    safetyTimeoutMs: timeoutMs + 2_000,
    signal: params.signal,
    spawn: params.spawn,
    onSpawn: params.onSpawn,
    onAbortError: (sig) => abortSignalReason(sig),
    onOversizeError: () => new Error('Rust workspace text search output exceeded 16 MiB limit'),
    onTimeoutOutcome: () => ({ ok: { files: [], totalMatches: 0, truncated: true } }),
    parseResponse: (raw) => parseRustTextSearchResponse(raw, params.rootPath, params.signal)
  })
}
