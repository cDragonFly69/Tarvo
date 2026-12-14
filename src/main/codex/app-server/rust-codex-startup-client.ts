import { existsSync } from 'node:fs'
import type { spawnProcess } from '@tavro/process-host'
import { RustNdjsonWorker } from '../../rust-runtime/rust-ndjson-worker'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import type { CodexConfiguredLaunchDefaults } from '../structured/launch/codex-configured-launch-defaults'

export type CodexStartupPhase = 'spawn' | 'initialize' | 'config_read' | 'complete'

export type CodexStartupPlan = {
  phase: CodexStartupPhase
  isColdStart: boolean
  effectiveTimeoutMs: number | null
  recommendedTimeoutMs: number
  slowWarningThresholdMs: number
  maxNoiseLines: number
  initializeParams: Record<string, unknown>
}

export type CodexStdoutNoiseKind = 'ansi_banner' | 'log_line' | 'plain_text'

export type CodexStdoutLineClassification =
  | { kind: 'empty' }
  | { kind: 'json_rpc_response'; id: number | string; result?: unknown; error?: unknown }
  | { kind: 'json_rpc_notification'; method: string; params?: unknown }
  | { kind: 'json_rpc_server_request'; id: number | string; method: string; params?: unknown }
  | { kind: 'noise_line'; noiseKind: CodexStdoutNoiseKind; preview: string }
  | { kind: 'invalid_json_object'; preview: string }

export type CodexParsedConfigRead = {
  configuredDefaults: CodexConfiguredLaunchDefaults | null
  resolvedProvider: string
  rawModelProvider: string
  writableRoots: string[] | null
}

export type CodexStartupDiagnosticKind =
  | 'cold_start_slow'
  | 'process_exited'
  | 'genuine_timeout'
  | 'protocol_error'
  | 'spawn_failed'

export type CodexStartupFailureInput = {
  phase: CodexStartupPhase
  elapsedMs: number
  budgetMs: number
  processAlive: boolean
  exitCode?: number | null
  signal?: string | null
  stderrTail?: string | null
  noiseLinesSkipped?: number
  notificationsSeen?: number
  rpcErrorCode?: number | null
  rpcErrorMessage?: string | null
  spawnError?: string | null
}

export type CodexStartupDiagnostic = {
  kind: CodexStartupDiagnosticKind
  phase: CodexStartupPhase
  method: string
  retryable: boolean
  keepWaiting: boolean
  elapsedMs: number
  budgetMs: number
  summary: string
  stderrExcerpt?: string
}

export type CodexStartupProbeRequest = {
  program: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  initializeTimeoutMs?: number
  configReadTimeoutMs?: number
  readConfig?: boolean
  configCwd?: string
  httpProvider?: string
  maxNoiseLines?: number
}

export type CodexStartupProbeStatus =
  | 'ready'
  | 'process_exited'
  | 'timed_out'
  | 'protocol_error'
  | 'spawn_failed'

export type CodexStartupProbeResult = {
  status: CodexStartupProbeStatus
  phase: CodexStartupPhase
  initializeMs?: number
  configReadMs?: number
  totalMs: number
  noiseLinesSkipped: number
  notificationsSeen: number
  initializeResult?: unknown
  configReadResult?: unknown
  configuredDefaults?: CodexConfiguredLaunchDefaults | null
  resolvedProvider?: string
  writableRoots?: string[] | null
  diagnostic?: CodexStartupDiagnostic
}

export class CodexRustStartupUnavailableError extends Error {
  readonly executablePath: string

  constructor(executablePath: string, cause?: unknown) {
    const detail = cause instanceof Error ? `: ${cause.message}` : ''
    super(
      `tavro-rust binary is required for Codex startup handshake (runtime-codex-startup) but is unavailable at ${executablePath}${detail}`
    )
    this.name = 'CodexRustStartupUnavailableError'
    this.executablePath = executablePath
  }
}

export function isCodexRustStartupUnavailableError(
  error: unknown
): error is CodexRustStartupUnavailableError {
  return error instanceof CodexRustStartupUnavailableError
}

type CodexStartupWorkerRequest =
  | {
      op: 'plan_handshake'
      callerTimeoutMs?: number | null
      isColdStart?: boolean
      phase: CodexStartupPhase
    }
  | {
      op: 'classify_line'
      line: string
    }
  | {
      op: 'parse_config_read'
      response: unknown
      httpProvider?: string | null
    }
  | ({ op: 'diagnose_failure' } & CodexStartupFailureInput)
  | ({ op: 'probe_startup' } & CodexStartupProbeRequest)

type CodexStartupWorkerResponse = {
  ok?: boolean
  error?: string
  plan?: CodexStartupPlan
  classification?: CodexStdoutLineClassification
  parsedConfig?: CodexParsedConfigRead
  diagnostic?: CodexStartupDiagnostic
  probe?: CodexStartupProbeResult
}

export type CodexStartupClientOptions = {
  executable?: string
  spawn?: typeof spawnProcess
  signal?: AbortSignal
}

let sharedWorker: RustNdjsonWorker<CodexStartupWorkerRequest, CodexStartupWorkerResponse> | null =
  null
let sharedWorkerExecutable: string | null = null

function assertRustBinaryPresent(executable: string): void {
  if (!existsSync(executable)) {
    throw new CodexRustStartupUnavailableError(executable)
  }
}

function getWorker(options: CodexStartupClientOptions = {}): {
  worker: RustNdjsonWorker<CodexStartupWorkerRequest, CodexStartupWorkerResponse>
  executable: string
  ephemeral: boolean
} {
  const executable = options.executable ?? resolveRustRuntimePath()
  assertRustBinaryPresent(executable)
  if (options.executable !== undefined || options.spawn !== undefined) {
    return {
      worker: new RustNdjsonWorker<CodexStartupWorkerRequest, CodexStartupWorkerResponse>({
        subcommand: 'runtime-codex-startup',
        executable,
        ...(options.spawn ? { spawn: options.spawn } : {})
      }),
      executable,
      ephemeral: true
    }
  }
  if (!sharedWorker || sharedWorkerExecutable !== executable) {
    sharedWorker?.dispose()
    sharedWorker = new RustNdjsonWorker<CodexStartupWorkerRequest, CodexStartupWorkerResponse>({
      subcommand: 'runtime-codex-startup',
      executable
    })
    sharedWorkerExecutable = executable
  }
  return { worker: sharedWorker, executable, ephemeral: false }
}

export function disposeSharedCodexStartupWorker(): void {
  sharedWorker?.dispose()
  sharedWorker = null
  sharedWorkerExecutable = null
}

async function callRustCodexStartup(
  payload: CodexStartupWorkerRequest,
  options: CodexStartupClientOptions = {}
): Promise<CodexStartupWorkerResponse> {
  const { worker, executable, ephemeral } = getWorker(options)
  try {
    return await worker.request(payload, options.signal)
  } catch (error) {
    if (error instanceof CodexRustStartupUnavailableError) {
      throw error
    }
    const msg = error instanceof Error ? error.message : String(error)
    if (msg.includes('ENOENT') || msg.includes('EACCES')) {
      throw new CodexRustStartupUnavailableError(executable, error)
    }
    throw error
  } finally {
    if (ephemeral) {
      worker.dispose()
    }
  }
}

export async function planCodexStartupViaRust(
  params: {
    callerTimeoutMs?: number | null
    isColdStart?: boolean
    phase: CodexStartupPhase
  },
  options: CodexStartupClientOptions = {}
): Promise<CodexStartupPlan> {
  const response = await callRustCodexStartup(
    {
      op: 'plan_handshake',
      ...(params.callerTimeoutMs !== undefined ? { callerTimeoutMs: params.callerTimeoutMs } : {}),
      ...(params.isColdStart !== undefined ? { isColdStart: params.isColdStart } : {}),
      phase: params.phase
    },
    options
  )
  if (!response.ok || !response.plan) {
    throw new Error(response.error ?? 'tavro-rust runtime-codex-startup plan_handshake failed')
  }
  return response.plan
}

export async function classifyCodexStdoutLineViaRust(
  line: string,
  options: CodexStartupClientOptions = {}
): Promise<CodexStdoutLineClassification> {
  const response = await callRustCodexStartup({ op: 'classify_line', line }, options)
  if (!response.ok || !response.classification) {
    throw new Error(response.error ?? 'tavro-rust runtime-codex-startup classify_line failed')
  }
  return response.classification
}

export async function parseCodexConfigReadViaRust(
  rawResponse: unknown,
  httpProvider?: string | null,
  options: CodexStartupClientOptions = {}
): Promise<CodexParsedConfigRead> {
  const response = await callRustCodexStartup(
    {
      op: 'parse_config_read',
      response: rawResponse,
      ...(httpProvider !== undefined ? { httpProvider } : {})
    },
    options
  )
  if (!response.ok || !response.parsedConfig) {
    throw new Error(response.error ?? 'tavro-rust runtime-codex-startup parse_config_read failed')
  }
  return response.parsedConfig
}

export async function diagnoseCodexStartupFailureViaRust(
  input: CodexStartupFailureInput,
  options: CodexStartupClientOptions = {}
): Promise<CodexStartupDiagnostic> {
  const response = await callRustCodexStartup({ op: 'diagnose_failure', ...input }, options)
  if (!response.ok || !response.diagnostic) {
    throw new Error(response.error ?? 'tavro-rust runtime-codex-startup diagnose_failure failed')
  }
  return response.diagnostic
}

export async function probeCodexStartupViaRust(
  request: CodexStartupProbeRequest,
  options: CodexStartupClientOptions = {}
): Promise<CodexStartupProbeResult> {
  const response = await callRustCodexStartup({ op: 'probe_startup', ...request }, options)
  if (!response.ok || !response.probe) {
    throw new Error(response.error ?? 'tavro-rust runtime-codex-startup probe_startup failed')
  }
  return response.probe
}
