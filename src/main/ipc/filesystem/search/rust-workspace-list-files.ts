import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import {
  FILE_INVENTORY_MAX_BYTES,
  FileInventoryCapacityError
} from '../../../../shared/file-listing/file-inventory-budget'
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
import { runRustWorkspaceCommand } from './rust-workspace-command-client'

export const LIST_TIMEOUT_MS = 10_000
// Allow up to 64 MiB serialized file inventory plus JSON envelope overhead.
export const MAX_LIST_RESPONSE_BYTES = FILE_INVENTORY_MAX_BYTES + 1024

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
  const text = new TextDecoder('utf-8', { fatal: true }).decode(rawStdout).trim()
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
      !Number.isSafeInteger(serializedBytes) ||
      serializedBytes < 2 ||
      typeof parseablePathCount !== 'number' ||
      !Number.isSafeInteger(parseablePathCount) ||
      parseablePathCount < 0 ||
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
  for (const limit of [params.maxResults, params.maxSerializedBytes, params.maxInventoryBytes]) {
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) {
      throw new RangeError('File listing limits must be non-negative safe integers')
    }
  }
  const timeoutMs = params.timeoutMs ?? LIST_TIMEOUT_MS
  const wsl = Boolean(params.wslDistro || params.wslDistroForOutput)
  const runPass = (args: string[], prefix: readonly string[] = []) =>
    runRustWorkspaceCommand(params, {
      subcommand: 'workspace-list-files',
      request: {
        rootPath: params.authorizedRootPath,
        excludePathPrefixes: params.excludePathPrefixes,
        maxResults: params.maxResults,
        maxSerializedBytes: params.maxSerializedBytes,
        maxInventoryBytes: Math.min(
          params.maxInventoryBytes ?? FILE_INVENTORY_MAX_BYTES,
          FILE_INVENTORY_MAX_BYTES
        ),
        candidatePaths: params.candidatePaths,
        nameFilterTokens: params.nameFilterTokens ?? [],
        timeoutMs
      },
      source: {
        primaryArgs: params.primaryArgs,
        ignoredPassArgs: params.ignoredPassArgs,
        includeIgnored: params.includeIgnored
      },
      maxResponseBytes: MAX_LIST_RESPONSE_BYTES,
      safetyTimeoutMs: wsl ? timeoutMs : timeoutMs * 2 + 2_000,
      onAbortError: fileListingCancellationError,
      onOversizeError: () => new FileInventoryCapacityError(),
      onTimeoutError: () => new ListingScanError('rg list timed out'),
      parseResponse(raw) {
        const result = parseRustListFilesResponse(raw, params.authorizedRootPath, params.signal)
        if (
          (params.maxResults !== undefined && result.files.length > params.maxResults) ||
          (params.maxSerializedBytes !== undefined &&
            result.files.length > 0 &&
            result.serializedBytes > params.maxSerializedBytes)
        ) {
          throw new FileInventoryCapacityError()
        }
        return result
      },
      pipe: {
        args,
        prefix,
        complete(result, code, signal) {
          if (
            result.stoppedEarly ||
            code === 0 ||
            code === 1 ||
            (code === 2 && result.parseablePathCount > prefix.length)
          ) {
            return result
          }
          throw new ListingScanError(`rg exited with ${signal ?? code}`)
        }
      }
    })
  if (!wsl || !params.includeIgnored) {
    return runPass(params.primaryArgs)
  }
  if (
    params.candidatePaths !== undefined ||
    (params.maxResults === undefined && params.maxSerializedBytes === undefined)
  ) {
    return runPass(params.ignoredPassArgs)
  }
  const primary = await runPass(params.primaryArgs)
  if (
    (params.maxResults !== undefined && primary.files.length >= params.maxResults) ||
    (params.maxSerializedBytes !== undefined &&
      primary.serializedBytes >= params.maxSerializedBytes)
  ) {
    return primary
  }
  try {
    return await runPass(params.ignoredPassArgs, primary.files)
  } catch (error) {
    if (
      params.nameFilterTokens?.length &&
      error instanceof ListingScanError &&
      !params.signal?.aborted
    ) {
      return primary
    }
    throw error
  }
}
class ListingScanError extends Error {}
