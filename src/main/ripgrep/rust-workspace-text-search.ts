import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcess } from 'node:child_process'
import { abortSignalReason } from '../../shared/concurrency/abort-signal-reason'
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
import { RipgrepSearchDiagnostics } from '../../shared/ripgrep/ripgrep-search-diagnostics'
import {
  RipgrepUnavailableError,
  ripgrepMissingCwdError
} from '../../shared/ripgrep/ripgrep-process-availability'
import { runRustWorkspaceCommand } from '../ipc/filesystem/search/rust-workspace-command-client'
import { bundledRipgrepUnavailableError } from './bundled-ripgrep-path'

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
  hostManaged?: boolean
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

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isSearchMatch(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'line' in value &&
    isCount(value.line) &&
    value.line > 0 &&
    'column' in value &&
    isCount(value.column) &&
    value.column > 0 &&
    'matchLength' in value &&
    isCount(value.matchLength) &&
    'lineContent' in value &&
    typeof value.lineContent === 'string' &&
    (!('displayColumn' in value) || isCount(value.displayColumn)) &&
    (!('displayMatchLength' in value) || isCount(value.displayMatchLength))
  )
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
    Array.isArray(value.matches) &&
    value.matches.every(isSearchMatch) &&
    (!('matchCount' in value) || value.matchCount === value.matches.length)
  )
}

export function parseRustTextSearchResponse(
  rawStdout: Buffer,
  rootPath: string,
  signal?: AbortSignal
): SearchResult {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(rawStdout).trim()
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
      !isCount(totalMatches) ||
      totalMatches > DEFAULT_SEARCH_MAX_RESULTS ||
      files.reduce((count, file) => count + file.matches.length, 0) !== totalMatches ||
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

export async function runRustWorkspaceTextSearch(
  params: RustWorkspaceTextSearchParams
): Promise<SearchResult> {
  const maxResults = Math.max(
    1,
    Math.min(params.options.maxResults ?? DEFAULT_SEARCH_MAX_RESULTS, DEFAULT_SEARCH_MAX_RESULTS)
  )
  const args = buildRgArgs(params.options.query, '.', params.options)
  const timeoutMs = params.timeoutMs ?? SEARCH_TIMEOUT_MS
  const skippablePathOsErrors =
    process.platform === 'win32' && !params.wslDistro && !params.wslDistroForOutput
      ? WINDOWS_UNOPENABLE_PATH_OS_ERRORS
      : []
  const diagnostics = new RipgrepSearchDiagnostics(new Set<number>(skippablePathOsErrors))
  try {
    return await runRustWorkspaceCommand(params, {
      subcommand: 'workspace-search-text',
      request: {
        rootPath: params.rootPath,
        resultRootPath: params.resultRootPath,
        maxResults,
        skippablePathOsErrors,
        timeoutMs
      },
      source: { args },
      maxResponseBytes: MAX_TEXT_SEARCH_RESPONSE_BYTES,
      safetyTimeoutMs: timeoutMs + 2_000,
      onAbortError: abortSignalReason,
      onOversizeError: () => new Error('Rust workspace text search output exceeded 16 MiB limit'),
      onTimeoutError: () => new Error('Rust workspace text search timed out'),
      parseResponse: (raw) => parseRustTextSearchResponse(raw, params.rootPath, params.signal),
      pipe: {
        hostManaged: params.hostManaged,
        framedText: true,
        args,
        onTimeoutMs: timeoutMs,
        onStderr: (chunk) => diagnostics.append(chunk),
        complete(result, code, signal, timedOut) {
          if (timedOut) {
            return { ...result, truncated: true }
          }
          const acc = {
            fileMap: new Map(),
            totalMatches: result.totalMatches,
            truncated: result.truncated
          }
          const failure = diagnostics.failure(code, signal, acc)
          if (failure) {
            throw failure
          }
          return { ...result, truncated: acc.truncated }
        }
      }
    })
  } catch (error) {
    throw error instanceof RipgrepUnavailableError ? bundledRipgrepUnavailableError() : error
  }
}
