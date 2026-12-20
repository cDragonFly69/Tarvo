import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { FileInventoryCapacityError } from '../../../../shared/file-listing/file-inventory-budget'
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
import { bundledRipgrepCommand } from '../../../ripgrep/bundled-ripgrep-path'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import { runLocalRustWorkspaceCommand } from './rust-workspace-command-client'
import { runWslPipedListFiles } from './rust-workspace-list-files-wsl'

export const LIST_TIMEOUT_MS = 10_000
const HOST_SAFETY_TIMEOUT_MS = 12_000
// Allow up to 64 MiB serialized file inventory plus JSON envelope overhead.
export const MAX_LIST_RESPONSE_BYTES = 68 * 1024 * 1024

export type RustWorkspaceListFilesParams = {
  authorizedRootPath: string
  primaryArgs: string[]
  ignoredPassArgs: string[]
  includeIgnored: boolean
  excludePathPrefixes: readonly string[]
  maxResults?: number
  maxSerializedBytes?: number
  maxInventoryBytes?: number
  candidatePaths?: readonly string[]
  nameFilterTokens?: readonly string[]
  wslDistro?: string
  wslDistroForOutput?: string
  signal?: AbortSignal
  timeoutMs?: number
  executable?: string
  rgProgram?: string
  spawn?: PipedProcessSpawner
}

export type RustWorkspaceListFilesResult = {
  files: string[]
  serializedBytes: number
  parseablePathCount: number
  stoppedEarly: boolean
}

type RustListFailureKind =
  | 'invalid_request'
  | 'missing_cwd'
  | 'unavailable'
  | 'transient_spawn'
  | 'spawn_failed'
  | 'file_inventory_capacity'
  | 'invalid_utf8'
  | 'wsl_backslash'
  | 'timed_out'
  | 'cancelled'
  | 'killed'
  | 'rg_exit'

const LIST_FAILURE_KINDS: ReadonlySet<string> = new Set([
  'invalid_request',
  'missing_cwd',
  'unavailable',
  'transient_spawn',
  'spawn_failed',
  'file_inventory_capacity',
  'invalid_utf8',
  'wsl_backslash',
  'timed_out',
  'cancelled',
  'killed',
  'rg_exit'
])

function isRustListFailureKind(value: unknown): value is RustListFailureKind {
  return typeof value === 'string' && LIST_FAILURE_KINDS.has(value)
}

function mapListFailure(
  kind: RustListFailureKind,
  message: string,
  authorizedRootPath: string,
  signal?: AbortSignal
): Error {
  switch (kind) {
    case 'unavailable':
      return new RipgrepUnavailableError()
    case 'transient_spawn':
      return new RipgrepLaunchFailureError(message)
    case 'missing_cwd':
      return ripgrepMissingCwdError(authorizedRootPath)
    case 'file_inventory_capacity':
      return new FileInventoryCapacityError()
    case 'invalid_utf8':
      return new RipgrepFilenameEncodingError()
    case 'wsl_backslash':
      return new RipgrepFilenameError(message)
    case 'cancelled':
      return fileListingCancellationError(signal)
    case 'invalid_request':
    case 'spawn_failed':
    case 'timed_out':
    case 'killed':
    case 'rg_exit':
      return new Error(message)
  }
}

export function parseRustListFilesResponse(
  rawStdout: Buffer,
  authorizedRootPath: string,
  signal?: AbortSignal
): RustWorkspaceListFilesResult {
  const text = rawStdout.toString('utf8').trim()
  if (!text) {
    throw new Error('Rust workspace list-files produced empty output')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Rust workspace list-files produced malformed JSON')
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Rust workspace list-files produced an invalid response envelope')
  }
  const status = 'status' in parsed ? parsed.status : undefined
  if (status === 'ok') {
    const files = 'files' in parsed ? parsed.files : undefined
    const serializedBytes = 'serializedBytes' in parsed ? parsed.serializedBytes : undefined
    const parseablePathCount =
      'parseablePathCount' in parsed ? parsed.parseablePathCount : undefined
    const stoppedEarly = 'stoppedEarly' in parsed ? parsed.stoppedEarly : undefined
    if (
      !Array.isArray(files) ||
      !files.every((entry) => typeof entry === 'string') ||
      typeof serializedBytes !== 'number' ||
      typeof parseablePathCount !== 'number' ||
      typeof stoppedEarly !== 'boolean'
    ) {
      throw new Error('Rust workspace list-files produced an invalid success payload')
    }
    return { files, serializedBytes, parseablePathCount, stoppedEarly }
  }
  if (status === 'error') {
    const kind = 'kind' in parsed ? parsed.kind : undefined
    const message = 'message' in parsed ? parsed.message : undefined
    if (!isRustListFailureKind(kind) || typeof message !== 'string') {
      throw new Error('Rust workspace list-files produced an invalid error payload')
    }
    throw mapListFailure(kind, message, authorizedRootPath, signal)
  }
  throw new Error('Rust workspace list-files produced an unknown response status')
}

export async function runRustWorkspaceListFiles(
  params: RustWorkspaceListFilesParams
): Promise<RustWorkspaceListFilesResult> {
  if (params.signal?.aborted) {
    throw fileListingCancellationError(params.signal)
  }
  if (params.wslDistro || params.wslDistroForOutput) {
    return runWslPipedListFiles(params)
  }
  const timeoutMs = params.timeoutMs ?? LIST_TIMEOUT_MS
  return runLocalRustWorkspaceCommand({
    subcommand: 'workspace-list-files',
    label: 'Rust workspace list-files',
    executable: params.executable ?? resolveRustRuntimePath(),
    request: {
      rootPath: params.authorizedRootPath,
      excludePathPrefixes: params.excludePathPrefixes,
      wslDistroForOutput: params.wslDistroForOutput,
      maxResults: params.maxResults,
      maxSerializedBytes: params.maxSerializedBytes,
      maxInventoryBytes: params.maxInventoryBytes,
      candidatePaths: params.candidatePaths,
      nameFilterTokens: params.nameFilterTokens ?? [],
      timeoutMs,
      source: {
        kind: 'rg',
        program: params.rgProgram ?? bundledRipgrepCommand({ wsl: false }),
        primaryArgs: params.primaryArgs,
        ignoredPassArgs: params.ignoredPassArgs,
        includeIgnored: params.includeIgnored,
        waitForCancelOnStdin: true
      }
    },
    maxResponseBytes: MAX_LIST_RESPONSE_BYTES,
    // Two passes may each take up to timeoutMs.
    safetyTimeoutMs: Math.max(timeoutMs * 2 + 2_000, HOST_SAFETY_TIMEOUT_MS),
    signal: params.signal,
    spawn: params.spawn,
    onAbortError: (sig) => fileListingCancellationError(sig),
    onOversizeError: () => new FileInventoryCapacityError(),
    onTimeoutOutcome: () => ({ err: new Error('rg list timed out') }),
    parseResponse: (raw) =>
      parseRustListFilesResponse(raw, params.authorizedRootPath, params.signal)
  })
}
