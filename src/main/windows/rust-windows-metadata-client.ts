import { callRustInprocess } from '../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../shared/errors/error-message'
import type { WindowsProcessIdentityRow, WindowsProcessRow } from './windows-process-table'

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
    super(`tavro-rust desktop-windows-metadata failed: ${detail}`)
    this.name = 'WindowsMetadataRustUnavailableError'
  }
}

type WindowsMetadataResponse = {
  ok: boolean
  error?: string
  cimRows?: WindowsProcessRow[] | null
  identityRows?: WindowsProcessIdentityRow[]
  truncated?: boolean
  cmdlineHealth?: CommandLineRecoveryHealth
  localStateKey?: DpapiLocalStateKeyResult
  dpapiBlob?: DpapiBlobMetadata
  dpapiUnprotect?: DpapiUnprotectClassification
}

function invokeWindowsMetadataSync(payload: Record<string, unknown>): WindowsMetadataResponse {
  let parsed: WindowsMetadataResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-windows-metadata emits WindowsMetadataResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-windows-metadata', `${JSON.stringify(payload)}\n`)
    ) as WindowsMetadataResponse
  } catch (error) {
    throw new WindowsMetadataRustUnavailableError(errorMessage(error))
  }

  if (!parsed.ok) {
    throw new WindowsMetadataRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustParseWindowsCimProcessRows(stdout: string): WindowsProcessRow[] | null {
  const res = invokeWindowsMetadataSync({ op: 'parse_cim_rows', stdout })
  if (res.cimRows === undefined) {
    throw new WindowsMetadataRustUnavailableError('missing cimRows field in response')
  }
  return res.cimRows
}

export function rustProjectWindowsIdentityRows(
  rows: readonly WindowsProcessRow[]
): WindowsProcessIdentityRow[] {
  const res = invokeWindowsMetadataSync({ op: 'project_identity_rows', rows })
  if (!res.identityRows) {
    throw new WindowsMetadataRustUnavailableError('missing identityRows field in response')
  }
  return res.identityRows
}

export function rustEvaluateCommandLineRecoveryHealth(
  selfPid: number,
  rows: readonly CommandLineHealthRow[]
): CommandLineRecoveryHealth {
  const res = invokeWindowsMetadataSync({ op: 'evaluate_cmdline_health', selfPid, rows })
  if (!res.cmdlineHealth) {
    throw new WindowsMetadataRustUnavailableError('missing cmdlineHealth field in response')
  }
  return res.cmdlineHealth
}

export function rustParseChromiumLocalStateDpapiKey(
  localStateJson: string
): DpapiLocalStateKeyResult {
  const res = invokeWindowsMetadataSync({ op: 'parse_local_state_dpapi_key', localStateJson })
  if (!res.localStateKey) {
    throw new WindowsMetadataRustUnavailableError('missing localStateKey field in response')
  }
  return res.localStateKey
}

export function rustInspectDpapiBlobHeader(blobBase64: string): DpapiBlobMetadata {
  const res = invokeWindowsMetadataSync({ op: 'inspect_dpapi_blob', blobBase64 })
  if (!res.dpapiBlob) {
    throw new WindowsMetadataRustUnavailableError('missing dpapiBlob field in response')
  }
  return res.dpapiBlob
}

export function rustClassifyDpapiUnprotectResult(input: {
  exitCode: number | null
  timedOut: boolean
  stderr: string
  stdout: string
}): DpapiUnprotectClassification {
  const res = invokeWindowsMetadataSync({
    op: 'classify_dpapi_unprotect',
    ...(input.exitCode !== null ? { exitCode: input.exitCode } : {}),
    timedOut: input.timedOut,
    stderr: input.stderr,
    stdout: input.stdout
  })
  if (!res.dpapiUnprotect) {
    throw new WindowsMetadataRustUnavailableError('missing dpapiUnprotect field in response')
  }
  return res.dpapiUnprotect
}
