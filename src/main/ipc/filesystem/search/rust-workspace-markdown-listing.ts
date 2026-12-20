import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { abortSignalReason } from '../../../../shared/concurrency/abort-signal-reason'
import type { MarkdownDocument } from '../../../../shared/file-listing/file-document'
import { MarkdownDocumentListingCapacityError } from '../../../../shared/file-listing/markdown-document-listing-limits'
import {
  RipgrepFilenameEncodingError,
  RipgrepFilenameError
} from '../../../../shared/ripgrep/ripgrep-filename-decoder'
import {
  ripgrepMissingCwdError,
  RipgrepUnavailableError
} from '../../../../shared/ripgrep/ripgrep-process-availability'
import { bundledRipgrepCommand } from '../../../ripgrep/bundled-ripgrep-path'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import { runLocalRustWorkspaceCommand } from './rust-workspace-command-client'
import { runWslPipedMarkdownListing } from './rust-workspace-markdown-listing-wsl'

export const MARKDOWN_LISTING_TIMEOUT_MS = 15_000
export const MAX_MARKDOWN_RESPONSE_BYTES = 16 * 1024 * 1024

export const MARKDOWN_DOCUMENT_GLOB = '*.{[mM][dD],[mM][dD][xX],[mM][aA][rR][kK][dD][oO][wW][nN]}'
export const MARKDOWN_DOCUMENT_LISTING_ARGS = [
  '--files',
  '--hidden',
  '--no-ignore',
  '--no-config',
  '--null',
  '--path-separator',
  '/',
  // Keep case variants in --glob: --iglob is applied after exclusions and can reopen hidden folders.
  '--glob',
  MARKDOWN_DOCUMENT_GLOB,
  '--glob',
  '!**/.*/',
  '--glob',
  '**/.github/',
  '--glob',
  '!**/node_modules/',
  '.'
]

export type RustWorkspaceMarkdownListingParams = {
  rootPath: string
  rgArgs?: string[]
  wslDistro?: string
  wslDistroForOutput?: string
  allowPartialListing?: boolean
  maxDocuments?: number
  maxMetadataBytes?: number
  maxPathBytes?: number
  signal?: AbortSignal
  timeoutMs?: number
  executable?: string
  rgProgram?: string
  spawn?: PipedProcessSpawner
}

type RustMarkdownFailureKind =
  | 'invalid_request'
  | 'missing_cwd'
  | 'unavailable'
  | 'transient_spawn'
  | 'spawn_failed'
  | 'capacity_exceeded'
  | 'invalid_utf8'
  | 'wsl_backslash'
  | 'invalid_path'
  | 'incomplete_path'
  | 'timed_out'
  | 'cancelled'
  | 'killed'
  | 'rg_exit'

const MARKDOWN_FAILURE_KINDS: ReadonlySet<string> = new Set([
  'invalid_request',
  'missing_cwd',
  'unavailable',
  'transient_spawn',
  'spawn_failed',
  'capacity_exceeded',
  'invalid_utf8',
  'wsl_backslash',
  'invalid_path',
  'incomplete_path',
  'timed_out',
  'cancelled',
  'killed',
  'rg_exit'
])

function mapMarkdownFailure(
  kind: RustMarkdownFailureKind,
  message: string,
  rootPath: string,
  signal?: AbortSignal
): Error {
  switch (kind) {
    case 'unavailable':
      return new RipgrepUnavailableError()
    case 'missing_cwd':
      return ripgrepMissingCwdError(rootPath)
    case 'capacity_exceeded':
      return new MarkdownDocumentListingCapacityError()
    case 'invalid_utf8':
      return new RipgrepFilenameEncodingError()
    case 'wsl_backslash':
      return new RipgrepFilenameError(message)
    case 'cancelled':
      return signal ? abortSignalReason(signal) : new Error(message)
    case 'invalid_request':
    case 'transient_spawn':
    case 'spawn_failed':
    case 'invalid_path':
    case 'incomplete_path':
    case 'timed_out':
    case 'killed':
    case 'rg_exit':
      return new Error(message)
  }
}

function isRustMarkdownFailureKind(value: unknown): value is RustMarkdownFailureKind {
  return typeof value === 'string' && MARKDOWN_FAILURE_KINDS.has(value)
}

function isMarkdownDocumentEntry(value: unknown): value is MarkdownDocument {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  return (
    'filePath' in value &&
    typeof value.filePath === 'string' &&
    'relativePath' in value &&
    typeof value.relativePath === 'string' &&
    'basename' in value &&
    typeof value.basename === 'string' &&
    'name' in value &&
    typeof value.name === 'string'
  )
}

export function parseRustMarkdownListingResponse(
  rawStdout: Buffer,
  rootPath: string,
  signal?: AbortSignal
): MarkdownDocument[] {
  const text = rawStdout.toString('utf8').trim()
  if (!text) {
    throw new Error('Rust workspace list-markdown produced empty output')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Rust workspace list-markdown produced malformed JSON')
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Rust workspace list-markdown produced an invalid response envelope')
  }
  const status = 'status' in parsed ? parsed.status : undefined
  if (status === 'ok') {
    const documents = 'documents' in parsed ? parsed.documents : undefined
    if (!Array.isArray(documents) || !documents.every(isMarkdownDocumentEntry)) {
      throw new Error('Rust workspace list-markdown produced an invalid success payload')
    }
    return documents
  }
  if (status === 'error') {
    const kind = 'kind' in parsed ? parsed.kind : undefined
    const message = 'message' in parsed ? parsed.message : undefined
    if (!isRustMarkdownFailureKind(kind) || typeof message !== 'string') {
      throw new Error('Rust workspace list-markdown produced an invalid error payload')
    }
    throw mapMarkdownFailure(kind, message, rootPath, signal)
  }
  throw new Error('Rust workspace list-markdown produced an unknown response status')
}

export function runRustWorkspaceMarkdownListing(
  params: RustWorkspaceMarkdownListingParams
): Promise<MarkdownDocument[]> {
  if (params.signal?.aborted) {
    return Promise.reject(abortSignalReason(params.signal))
  }
  if (params.wslDistro || params.wslDistroForOutput) {
    return runWslPipedMarkdownListing(params)
  }
  const timeoutMs = params.timeoutMs ?? MARKDOWN_LISTING_TIMEOUT_MS
  return runLocalRustWorkspaceCommand({
    subcommand: 'workspace-list-markdown',
    label: 'Rust workspace list-markdown',
    executable: params.executable ?? resolveRustRuntimePath(),
    request: {
      rootPath: params.rootPath,
      wslDistroForOutput: params.wslDistroForOutput,
      allowPartialListing: params.allowPartialListing ?? true,
      maxDocuments: params.maxDocuments,
      maxMetadataBytes: params.maxMetadataBytes,
      maxPathBytes: params.maxPathBytes,
      timeoutMs,
      source: {
        kind: 'rg',
        program: params.rgProgram ?? bundledRipgrepCommand({ wsl: false }),
        args: params.rgArgs ?? MARKDOWN_DOCUMENT_LISTING_ARGS,
        waitForCancelOnStdin: true
      }
    },
    maxResponseBytes: MAX_MARKDOWN_RESPONSE_BYTES,
    safetyTimeoutMs: timeoutMs + 2_000,
    unrefTimer: true,
    signal: params.signal,
    spawn: params.spawn,
    onAbortError: (sig) => abortSignalReason(sig),
    onOversizeError: () => new MarkdownDocumentListingCapacityError(),
    onTimeoutOutcome: () => ({ err: new Error('Markdown document listing timed out') }),
    parseResponse: (raw) => parseRustMarkdownListingResponse(raw, params.rootPath, params.signal)
  })
}
