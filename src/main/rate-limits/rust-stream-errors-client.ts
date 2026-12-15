import type { UsageRateLimitFailureKind } from '../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  callRustQuotaCatalog,
  type RustQuotaCatalogClientOptions
} from './rust-quota-catalog-process'

export type { RustQuotaCatalogClientOptions }

export type StreamTerminalFormat = 'sse' | 'jsonl'

export type StreamTerminalStatus =
  | 'completed'
  | 'in_progress'
  | 'truncated'
  | 'tool_call_pending'
  | 'empty'
  | 'html_redirect'
  | 'error'

export type StreamTerminalError = {
  code: string
  message: string
  statusCode: number
  retryable: boolean
  failureKind: UsageRateLimitFailureKind
  sanitizedSummary: string
}

export type StreamTerminalInput = {
  format: StreamTerminalFormat | string
  protocol?: string
  contentType?: string
  chunks: readonly string[]
  eof: boolean
  maxBytes?: number
  maxEventBytes?: number
}

export type StreamTerminalOpenInput = {
  format: StreamTerminalFormat | string
  protocol?: string
  contentType?: string
  maxBytes?: number
  maxEventBytes?: number
}

export type StreamTerminalOutput = {
  status: StreamTerminalStatus
  finishReason?: string
  completed: boolean
  sawData: boolean
  sawDoneMarker: boolean
  pendingToolCalls: number
  openBlocks: number
  eventCount: number
  totalBytes: number
  htmlRedirectDetected: boolean
  error?: StreamTerminalError
}

export type StreamTerminalOpenOutput = {
  sessionId: number
  state: StreamTerminalOutput
}

export type ThrownUsageRequestErrorInput = {
  errorName?: string
  message?: string
  isSyntaxError?: boolean
  code?: string
  timedOut?: boolean
}

export type ThrownUsageRequestErrorOutput = {
  failureKind: Extract<UsageRateLimitFailureKind, 'network' | 'parse'>
  category: 'parse' | 'timeout' | 'network'
  retryable: boolean
  sanitizedSummary: string
}

export type ClaudeOAuthUsageErrorInput = {
  kind: 'oauth' | 'request' | 'unknown'
  status?: number
  message?: string
  requestFailureKind?: UsageRateLimitFailureKind
}

export type RustClaudeUsageErrorClassification = {
  failureKind: UsageRateLimitFailureKind
  shouldAttemptCliFallback: boolean
  shouldAttemptDelegatedRefresh: boolean
  terminal: boolean
  sanitizedSummary: string
}

export type CodexRpcFailureClassification = {
  failureKind?: UsageRateLimitFailureKind
  sanitizedSummary: string
}

export type HttpUsageErrorInput = {
  status?: number
  contentType?: string
  body?: string
  errorName?: string
  message?: string
  errorCode?: string
  timedOut?: boolean
  provider?: string
}

export type HttpUsageErrorClassification = {
  failureKind: UsageRateLimitFailureKind
  category: string
  retryable: boolean
  htmlLoginRedirect: boolean
  quotaExhausted: boolean
  sanitizedSummary: string
}

export type SanitizedErrorSummary = {
  summary: string
  redacted: boolean
  truncated: boolean
  originalChars: number
}

export async function evaluateStreamTerminalViaRust(
  input: StreamTerminalInput,
  options?: RustQuotaCatalogClientOptions
): Promise<StreamTerminalOutput> {
  return await callRustQuotaCatalog<StreamTerminalOutput>(
    'evaluateStreamTerminal',
    { input },
    options
  )
}

export async function openStreamTerminalSessionViaRust(
  input: StreamTerminalOpenInput,
  options?: RustQuotaCatalogClientOptions
): Promise<StreamTerminalOpenOutput> {
  return await callRustQuotaCatalog<StreamTerminalOpenOutput>('streamTerminalOpen', input, options)
}

export async function feedStreamTerminalSessionViaRust(
  sessionId: number,
  chunk: string,
  options?: RustQuotaCatalogClientOptions
): Promise<StreamTerminalOutput> {
  return await callRustQuotaCatalog<StreamTerminalOutput>(
    'streamTerminalFeed',
    { sessionId, chunk },
    options
  )
}

export async function finishStreamTerminalSessionViaRust(
  sessionId: number,
  options?: RustQuotaCatalogClientOptions
): Promise<StreamTerminalOutput> {
  return await callRustQuotaCatalog<StreamTerminalOutput>(
    'streamTerminalFinish',
    { sessionId },
    options
  )
}

function extractThrownErrorInput(error: unknown): ThrownUsageRequestErrorInput {
  if (error instanceof Error) {
    const cause = 'cause' in error ? error.cause : undefined
    const directCode = 'code' in error && typeof error.code === 'string' ? error.code : undefined
    const causeCode =
      cause instanceof Error && 'code' in cause && typeof cause.code === 'string'
        ? cause.code
        : undefined
    return {
      errorName: error.name,
      message: error.message,
      isSyntaxError: error instanceof SyntaxError,
      ...(directCode || causeCode ? { code: directCode ?? causeCode } : {})
    }
  }
  return {
    message: String(error),
    isSyntaxError: false
  }
}

export async function classifyThrownUsageRequestErrorViaRust(
  error: unknown,
  options?: RustQuotaCatalogClientOptions
): Promise<ThrownUsageRequestErrorOutput> {
  return await callRustQuotaCatalog<ThrownUsageRequestErrorOutput>(
    'classifyThrownUsageRequestError',
    { input: extractThrownErrorInput(error) },
    options
  )
}

export async function classifyClaudeOAuthUsageErrorViaRust(
  input: ClaudeOAuthUsageErrorInput,
  options?: RustQuotaCatalogClientOptions
): Promise<RustClaudeUsageErrorClassification> {
  return await callRustQuotaCatalog<RustClaudeUsageErrorClassification>(
    'classifyClaudeOAuthUsageError',
    { input },
    options
  )
}

export async function classifyCodexRpcFailureKindViaRust(
  message: string,
  options?: RustQuotaCatalogClientOptions
): Promise<CodexRpcFailureClassification> {
  return await callRustQuotaCatalog<CodexRpcFailureClassification>(
    'classifyCodexRpcFailureKind',
    { input: { message } },
    options
  )
}

export async function classifyHttpUsageErrorViaRust(
  input: HttpUsageErrorInput,
  options?: RustQuotaCatalogClientOptions
): Promise<HttpUsageErrorClassification> {
  return await callRustQuotaCatalog<HttpUsageErrorClassification>(
    'classifyHttpUsageError',
    { input },
    options
  )
}

export async function sanitizeErrorSummaryViaRust(
  text: string,
  maxChars?: number,
  options?: RustQuotaCatalogClientOptions
): Promise<SanitizedErrorSummary> {
  return await callRustQuotaCatalog<SanitizedErrorSummary>(
    'sanitizeErrorSummary',
    { input: { text, ...(maxChars !== undefined ? { maxChars } : {}) } },
    options
  )
}
