import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { fileListingCancellationError } from '../../../../shared/file-listing/file-listing-cancellation'
import {
  RipgrepFilenameEncodingError,
  RipgrepFilenameError
} from '../../../../shared/ripgrep/ripgrep-filename-decoder'
import {
  ripgrepMissingCwdError,
  RipgrepLaunchFailureError,
  RipgrepUnavailableError
} from '../../../../shared/ripgrep/ripgrep-process-availability'

export const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
export const MAX_STDERR_BYTES = 8 * 1024
export const SEARCH_TIMEOUT_MS = 10_000
export const HOST_SAFETY_TIMEOUT_MS = 12_000

export type RustWorkspacePathSearchResult = {
  paths: string[]
  totalCount: number
  truncated: boolean
}

export type RustWorkspacePathSearchParams = {
  rgArgs: string[]
  authorizedRootPath: string
  query: string
  limit: number
  excludePathPrefixes: readonly string[]
  wslDistro?: string
  wslDistroForOutput?: string
  signal?: AbortSignal
  timeoutMs?: number
  maxPathBytes?: number
  executable?: string
  rgProgram?: string
  spawn?: PipedProcessSpawner
}

type RustFailureKind =
  | 'invalid_request'
  | 'missing_cwd'
  | 'unavailable'
  | 'transient_spawn'
  | 'spawn_failed'
  | 'path_too_large'
  | 'invalid_utf8'
  | 'wsl_backslash'
  | 'timed_out'
  | 'cancelled'
  | 'killed'
  | 'rg_exit'

type RustResponse =
  | { status: 'ok'; paths: string[]; totalCount: number; truncated: boolean }
  | {
      status: 'error'
      kind: RustFailureKind
      message: string
      code?: string
      exitCode?: number
    }

function mapRustFailure(
  response: Extract<RustResponse, { status: 'error' }>,
  authorizedRootPath: string,
  signal?: AbortSignal
): Error {
  switch (response.kind) {
    case 'unavailable':
      return new RipgrepUnavailableError()
    case 'transient_spawn':
      return new RipgrepLaunchFailureError(response.message)
    case 'missing_cwd':
      return ripgrepMissingCwdError(authorizedRootPath)
    case 'invalid_utf8':
      return new RipgrepFilenameEncodingError()
    case 'wsl_backslash':
      return new RipgrepFilenameError(response.message)
    case 'cancelled':
      return fileListingCancellationError(signal)
    case 'invalid_request':
    case 'spawn_failed':
    case 'path_too_large':
    case 'timed_out':
    case 'killed':
    case 'rg_exit':
      return new Error(response.message)
  }
}

const RUST_FAILURE_KINDS: ReadonlySet<string> = new Set([
  'invalid_request',
  'missing_cwd',
  'unavailable',
  'transient_spawn',
  'spawn_failed',
  'path_too_large',
  'invalid_utf8',
  'wsl_backslash',
  'timed_out',
  'cancelled',
  'killed',
  'rg_exit'
])

function isRustFailureKind(value: unknown): value is RustFailureKind {
  return typeof value === 'string' && RUST_FAILURE_KINDS.has(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

export function parseRustWorkspacePathSearchResponse(
  rawStdout: Buffer,
  authorizedRootPath: string,
  signal?: AbortSignal
): RustWorkspacePathSearchResult {
  const text = rawStdout.toString('utf8').trim()
  if (!text) {
    throw new Error('Rust workspace path search produced empty output')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Rust workspace path search produced malformed JSON')
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Rust workspace path search produced an invalid response envelope')
  }
  const status = 'status' in parsed ? parsed.status : undefined
  if (status === 'ok') {
    const paths = 'paths' in parsed ? parsed.paths : undefined
    const totalCount = 'totalCount' in parsed ? parsed.totalCount : undefined
    const truncated = 'truncated' in parsed ? parsed.truncated : undefined
    if (!isStringArray(paths) || typeof totalCount !== 'number' || typeof truncated !== 'boolean') {
      throw new Error('Rust workspace path search produced an invalid success payload')
    }
    return { paths, totalCount, truncated }
  }
  if (status === 'error') {
    const kind = 'kind' in parsed ? parsed.kind : undefined
    const message = 'message' in parsed ? parsed.message : undefined
    const code = 'code' in parsed && typeof parsed.code === 'string' ? parsed.code : undefined
    const exitCode =
      'exitCode' in parsed && typeof parsed.exitCode === 'number' ? parsed.exitCode : undefined
    if (!isRustFailureKind(kind) || typeof message !== 'string') {
      throw new Error('Rust workspace path search produced an invalid error payload')
    }
    throw mapRustFailure(
      { status: 'error', kind, message, code, exitCode },
      authorizedRootPath,
      signal
    )
  }
  throw new Error('Rust workspace path search produced an unknown response status')
}

export function terminateRustWorkspaceChild(
  child: ChildProcessByStdio<Writable, Readable, Readable> | null
): void {
  if (!child) {
    return
  }
  try {
    child.stdin.destroy()
  } catch {
    /* ignore */
  }
  if (!child.killed && child.exitCode === null && child.signalCode === null) {
    try {
      child.kill('SIGKILL')
    } catch {
      /* ignore */
    }
  }
}
