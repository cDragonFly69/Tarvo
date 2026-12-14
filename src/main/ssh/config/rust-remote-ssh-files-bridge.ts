import { RustNdjsonWorker } from '../../rust-runtime/rust-ndjson-worker'
import type { FilesystemPathFlavor } from '../../../shared/file-access/filesystem-path-flavor'
import {
  RustRemoteBridgeError,
  invokeRemoteSubcommandSync,
  resolveRemoteRustExecutable
} from './rust-remote-ssh-bridge'

type BridgeWorkerRequest = Record<string, unknown>
type BridgeWorkerResponse = { ok?: boolean; error?: string } & Record<string, unknown>

let sharedBridgeWorker: RustNdjsonWorker<BridgeWorkerRequest, BridgeWorkerResponse> | null = null
let sharedBridgeExecutable: string | null = null

function getRemoteBridgeWorker(executable?: string): {
  worker: RustNdjsonWorker<BridgeWorkerRequest, BridgeWorkerResponse>
  ephemeral: boolean
} {
  if (executable) {
    return {
      worker: new RustNdjsonWorker<BridgeWorkerRequest, BridgeWorkerResponse>({
        subcommand: 'remote-ssh-bridge',
        executable
      }),
      ephemeral: true
    }
  }
  const resolved = resolveRemoteRustExecutable()
  if (!sharedBridgeWorker || sharedBridgeExecutable !== resolved) {
    sharedBridgeWorker?.dispose()
    sharedBridgeWorker = new RustNdjsonWorker<BridgeWorkerRequest, BridgeWorkerResponse>({
      subcommand: 'remote-ssh-bridge',
      executable: resolved
    })
    sharedBridgeExecutable = resolved
  }
  return { worker: sharedBridgeWorker, ephemeral: false }
}

export function disposeRemoteBridgeWorker(): void {
  sharedBridgeWorker?.dispose()
  sharedBridgeWorker = null
  sharedBridgeExecutable = null
}

async function requestBridgeWorker<T>(
  payload: BridgeWorkerRequest,
  executable?: string
): Promise<T> {
  const { worker, ephemeral } = getRemoteBridgeWorker(executable)
  try {
    const response = await worker.request(payload)
    if (response.ok === false) {
      throw new RustRemoteBridgeError(
        response.error || 'tavro-rust remote-ssh-bridge rejected request'
      )
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust remote-ssh-bridge protocol JSON matches T.
    return response as unknown as T
  } catch (error) {
    if (error instanceof RustRemoteBridgeError) {
      throw error
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustRemoteBridgeError(`tavro-rust remote-ssh-bridge failed: ${detail}`)
  } finally {
    if (ephemeral) {
      worker.dispose()
    }
  }
}

export type RustRemoteDirEntry = {
  name: string
  isDirectory: boolean
}

export type RustRemoteBrowseParseOutput = {
  ok: boolean
  resolvedPath?: string
  entries?: RustRemoteDirEntry[]
  pathFlavor?: FilesystemPathFlavor
  error?: string
  errorKind?: 'remote_browse_error' | 'plain'
  exitCode?: number | null
}

export function buildPosixBrowseCommandSyncViaRust(dirPath: string, executable?: string): string {
  const res = invokeRemoteSubcommandSync<{ command: string }>(
    'remote-ssh-bridge',
    { op: 'browse_build_posix_command', dirPath },
    executable
  )
  return res.command
}

export function buildWindowsBrowseScriptSyncViaRust(dirPath: string, executable?: string): string {
  const res = invokeRemoteSubcommandSync<{ script: string }>(
    'remote-ssh-bridge',
    { op: 'browse_build_windows_script', dirPath },
    executable
  )
  return res.script
}

export async function buildPosixBrowseCommandViaRust(
  dirPath: string,
  executable?: string
): Promise<string> {
  const res = await requestBridgeWorker<{ command: string }>(
    { op: 'browse_build_posix_command', dirPath },
    executable
  )
  return res.command
}

export async function buildWindowsBrowseScriptViaRust(
  dirPath: string,
  executable?: string
): Promise<string> {
  const res = await requestBridgeWorker<{ script: string }>(
    { op: 'browse_build_windows_script', dirPath },
    executable
  )
  return res.script
}

export async function parseRemoteBrowseOutputViaRust(
  stdout: string,
  stderr: string,
  exitCode: number | null,
  pathFlavor: FilesystemPathFlavor,
  executable?: string
): Promise<RustRemoteBrowseParseOutput> {
  const res = await requestBridgeWorker<{ result: RustRemoteBrowseParseOutput }>(
    { op: 'browse_parse_output', stdout, stderr, exitCode, pathFlavor },
    executable
  )
  return res.result
}

export async function isPosixCommandNotFoundViaRust(
  exitCode: number | null,
  executable?: string
): Promise<boolean> {
  const res = await requestBridgeWorker<{ isNotFound: boolean }>(
    { op: 'browse_is_posix_not_found', exitCode },
    executable
  )
  return res.isNotFound
}

export type RustDirectoryTransferBudgetState = {
  retainedBytes: number
  entries: number
}

export type RustDirectoryTransferBudgetRecordResult = {
  ok: boolean
  bytes?: number
  state: RustDirectoryTransferBudgetState
  errorCode?: string
  error?: string
}

export function transferBudgetRecordViaRust(
  state: RustDirectoryTransferBudgetState,
  paths: readonly string[],
  depth: number,
  executable?: string
): RustDirectoryTransferBudgetRecordResult {
  const res = invokeRemoteSubcommandSync<{ result: RustDirectoryTransferBudgetRecordResult }>(
    'remote-ssh-bridge',
    { op: 'transfer_budget_record', state, paths: [...paths], depth },
    executable
  )
  return res.result
}

export function transferBudgetReleaseViaRust(
  state: RustDirectoryTransferBudgetState,
  bytes: number,
  entries: number,
  executable?: string
): RustDirectoryTransferBudgetState {
  const res = invokeRemoteSubcommandSync<{ state: RustDirectoryTransferBudgetState }>(
    'remote-ssh-bridge',
    { op: 'transfer_budget_release', state, bytes, entries },
    executable
  )
  return res.state
}

export type RustSftpNamespaceMapping = {
  homeRelativeNamespaceRoot: string
  homeRelativePath: string
  shellProbePath: string
  homeRelativeProbePath: string
}

export type RustSftpMarkerProbe =
  | { kind: 'present' }
  | { kind: 'absent' }
  | { kind: 'inconclusive'; detail: string }

export type RustSftpNamespaceDecision = {
  action: 'retain' | 'redirect'
  path: string
  inconclusiveOperation?: string
  inconclusiveDetail?: string
}

export async function validateSftpNamespaceMappingViaRust(
  shellAbsolutePath: string,
  mapping: RustSftpNamespaceMapping,
  executable?: string
): Promise<{ valid: boolean; error?: string }> {
  return requestBridgeWorker<{ valid: boolean; error?: string }>(
    { op: 'sftp_validate_namespace_mapping', shellAbsolutePath, mapping },
    executable
  )
}

export async function normalizeSftpStartPathViaRust(
  rawPath: string | null,
  executable?: string
): Promise<string | null> {
  const res = await requestBridgeWorker<{ normalized: string | null }>(
    { op: 'sftp_normalize_start_path', rawPath },
    executable
  )
  return res.normalized
}

export async function decideSftpNamespaceRedirectViaRust(
  args: {
    shellAbsolutePath: string
    reportedStartPath: string | null
    mapping: RustSftpNamespaceMapping
    shellMarker?: RustSftpMarkerProbe
    candidateMarker?: RustSftpMarkerProbe
  },
  executable?: string
): Promise<{ valid: boolean; decision?: RustSftpNamespaceDecision; error?: string }> {
  return requestBridgeWorker<{
    valid: boolean
    decision?: RustSftpNamespaceDecision
    error?: string
  }>({ op: 'sftp_decide_namespace_redirect', ...args }, executable)
}
