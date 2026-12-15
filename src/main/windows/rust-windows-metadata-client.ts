import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import type { WindowsProcessIdentityRow, WindowsProcessRow } from './windows-process-table'

const WINDOWS_METADATA_BRIDGE_TIMEOUT_MS = 5_000
const WINDOWS_METADATA_BRIDGE_MAX_OUTPUT_BYTES = 16 * 1024 * 1024

export type CommandLineHealthRow = {
  pid: number
  commandLine?: string
}

export type CommandLineRecoveryHealth = {
  status: 'healthy' | 'refused' | 'self_missing'
  shouldWarn: boolean
  processes: number
  withCommandLine: number
  truncated: boolean
}

export type DpapiBlobMetadata = {
  valid: boolean
  keyScheme: string
  envelopeVersion?: number
  masterKeyVersion?: number
  hasStandardProviderGuid: boolean
  payloadBytes: number
  errorKind: string
}

export type DpapiLocalStateKeyResult = {
  status: 'ok' | 'absent' | 'unreadable'
  wrappedKey?: string
  keyScheme?: string
  blobMetadata?: DpapiBlobMetadata
  errorKind?: string
}

export type DpapiUnprotectClassification = {
  status: 'ok' | 'rejected' | 'error'
  retryable: boolean
  errorKind: string
  plaintextBase64?: string
}

export class WindowsMetadataRustUnavailableError extends Error {
  readonly code = 'WINDOWS_METADATA_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-windows-metadata is unavailable: ${detail}`)
    this.name = 'WindowsMetadataRustUnavailableError'
  }
}

export function resolveWindowsMetadataRustExecutable(executable?: string): string {
  if (executable) {
    return executable
  }
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

type WindowsMetadataResponse = {
  ok: boolean
  error?: string
  cimRows?: WindowsProcessRow[] | null
  identityRows?: WindowsProcessIdentityRow[]
  truncated?: boolean
  cmdlineHealth?: CommandLineRecoveryHealth
  resolvedPath?: string
  localStateKey?: DpapiLocalStateKeyResult
  dpapiBlob?: DpapiBlobMetadata
  dpapiUnprotect?: DpapiUnprotectClassification
}

function invokeWindowsMetadataSync(
  payload: Record<string, unknown>,
  executable?: string
): WindowsMetadataResponse {
  const binaryPath = resolveWindowsMetadataRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new WindowsMetadataRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-windows-metadata'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: WINDOWS_METADATA_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: WINDOWS_METADATA_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new WindowsMetadataRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new WindowsMetadataRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new WindowsMetadataRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: WindowsMetadataResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-windows-metadata emits WindowsMetadataResponse JSON.
    parsed = JSON.parse(stdout) as WindowsMetadataResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new WindowsMetadataRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new WindowsMetadataRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustParseWindowsCimProcessRows(
  stdout: string,
  executable?: string
): WindowsProcessRow[] | null {
  const res = invokeWindowsMetadataSync({ op: 'parse_cim_rows', stdout }, executable)
  if (res.cimRows === undefined) {
    throw new WindowsMetadataRustUnavailableError('missing cimRows field in response')
  }
  return res.cimRows
}

export function rustProjectWindowsIdentityRows(
  rows: readonly WindowsProcessRow[],
  executable?: string
): WindowsProcessIdentityRow[] {
  const res = invokeWindowsMetadataSync({ op: 'project_identity_rows', rows }, executable)
  if (!res.identityRows) {
    throw new WindowsMetadataRustUnavailableError('missing identityRows field in response')
  }
  return res.identityRows
}

export function rustEvaluateCommandLineRecoveryHealth(
  selfPid: number,
  rows: readonly CommandLineHealthRow[],
  executable?: string
): CommandLineRecoveryHealth {
  const res = invokeWindowsMetadataSync(
    { op: 'evaluate_cmdline_health', selfPid, rows },
    executable
  )
  if (!res.cmdlineHealth) {
    throw new WindowsMetadataRustUnavailableError('missing cmdlineHealth field in response')
  }
  return res.cmdlineHealth
}

export function rustResolveSystem32ExePath(
  exe: string,
  systemRoot?: string,
  windir?: string,
  executable?: string
): string {
  const res = invokeWindowsMetadataSync(
    {
      op: 'resolve_system32_path',
      exe,
      ...(systemRoot !== undefined ? { systemRoot } : {}),
      ...(windir !== undefined ? { windir } : {})
    },
    executable
  )
  if (typeof res.resolvedPath !== 'string') {
    throw new WindowsMetadataRustUnavailableError('missing resolvedPath field in response')
  }
  return res.resolvedPath
}

export function rustParseChromiumLocalStateDpapiKey(
  localStateJson: string,
  executable?: string
): DpapiLocalStateKeyResult {
  const res = invokeWindowsMetadataSync(
    { op: 'parse_local_state_dpapi_key', localStateJson },
    executable
  )
  if (!res.localStateKey) {
    throw new WindowsMetadataRustUnavailableError('missing localStateKey field in response')
  }
  return res.localStateKey
}

export function rustInspectDpapiBlobHeader(
  blobBase64: string,
  executable?: string
): DpapiBlobMetadata {
  const res = invokeWindowsMetadataSync({ op: 'inspect_dpapi_blob', blobBase64 }, executable)
  if (!res.dpapiBlob) {
    throw new WindowsMetadataRustUnavailableError('missing dpapiBlob field in response')
  }
  return res.dpapiBlob
}

export function rustClassifyDpapiUnprotectResult(
  input: {
    exitCode: number | null
    timedOut: boolean
    stderr: string
    stdout: string
  },
  executable?: string
): DpapiUnprotectClassification {
  const res = invokeWindowsMetadataSync(
    {
      op: 'classify_dpapi_unprotect',
      ...(input.exitCode !== null ? { exitCode: input.exitCode } : {}),
      timedOut: input.timedOut,
      stderr: input.stderr,
      stdout: input.stdout
    },
    executable
  )
  if (!res.dpapiUnprotect) {
    throw new WindowsMetadataRustUnavailableError('missing dpapiUnprotect field in response')
  }
  return res.dpapiUnprotect
}
