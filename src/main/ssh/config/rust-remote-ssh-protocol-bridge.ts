import { runProcess } from '@tavro/process-host'
import type { ProcessResult } from '@tavro/process-host/process-spec'
import { errorMessage } from '../../../shared/errors/error-message'
import {
  invokeRemoteSubcommandSync,
  resolveRemoteRustExecutable,
  RustRemoteBridgeError
} from './rust-remote-ssh-bridge'
import type { HostKeyDecision, HostKeyDecisionInput } from '../host-keys/ssh-host-key-decision'
import type { KnownHostsOutcome } from '../host-keys/ssh-known-hosts'

export type RustSshIncludeExpandRequest = {
  configPath: string
  home: string
  username: string
  uid?: string
  hostname: string
  shortHostname: string
  env: Record<string, string>
}

export type RustSshIncludeExpandResult = {
  text: string
  warnings: string[]
  expandedFiles: number
}

export type RustIdentityFileTokenContext = {
  home?: string
  username?: string
  uid?: string
  hostname?: string
  shortHostname?: string
  resolvedHostname?: string
  resolvedHost?: string
  resolvedPort?: string
  resolvedUser?: string
  env: Record<string, string>
}

export type RustKnownHostsEntry = {
  marker?: 'revoked' | 'cert-authority'
  patterns: string[]
  hashed?: { saltBase64: string; hashBase64: string }
  negations: string[]
  keyType: string
  keyBase64: string
}

export type RustKnownHostsQuery = {
  host: string
  port: number
  keyType: string
  keyBase64: string
  isHostKeyAlias?: boolean
}

/** Reads the user's config files, which the in-process module cannot do. */
export async function expandSshConfigIncludesViaRust(
  request: RustSshIncludeExpandRequest,
  executable = resolveRemoteRustExecutable()
): Promise<RustSshIncludeExpandResult> {
  let result: ProcessResult
  try {
    result = await runProcess({
      program: executable,
      args: ['remote-ssh-protocol'],
      input: `${JSON.stringify({ op: 'expand_includes', ...request })}\n`,
      timeoutMs: 10_000,
      maxOutputBytes: 16 * 1024 * 1024
    })
  } catch (error) {
    throw new RustRemoteBridgeError(`expand_includes failed to launch: ${errorMessage(error)}`)
  }
  if (result.timedOut || result.code !== 0) {
    throw new RustRemoteBridgeError(
      result.stderr.trim() || `tavro-rust expand_includes exited with ${String(result.code)}`
    )
  }
  if (result.outputTruncated) {
    throw new RustRemoteBridgeError('expand_includes exceeded the output limit')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust expand_includes emits RustSshIncludeExpandResult JSON.
  return JSON.parse(result.stdout) as RustSshIncludeExpandResult
}

export function expandIdentityFileTokensViaRust(
  value: string,
  context: RustIdentityFileTokenContext
): string {
  const response = invokeRemoteSubcommandSync<{ expanded: string }>('remote-ssh-protocol', {
    op: 'expand_identity_file_tokens',
    value,
    ...context
  })
  return response.expanded
}

export function readHostKeyTypeViaRust(key: Buffer): string | undefined {
  const response = invokeRemoteSubcommandSync<{ keyType: string | null }>('remote-ssh-protocol', {
    op: 'read_host_key_type',
    keyBase64: key.toString('base64')
  })
  return response.keyType ?? undefined
}

export function formatHostKeyFingerprintViaRust(sha256Base64: string): string {
  const response = invokeRemoteSubcommandSync<{ fingerprint: string }>('remote-ssh-protocol', {
    op: 'format_host_key_fingerprint',
    sha256Base64
  })
  return response.fingerprint
}

export function hostKeyFingerprintOfViaRust(key: Buffer): string {
  const response = invokeRemoteSubcommandSync<{ fingerprint: string }>('remote-ssh-protocol', {
    op: 'host_key_fingerprint',
    keyBase64: key.toString('base64')
  })
  return response.fingerprint
}

export function parseKnownHostsLineViaRust(line: string): RustKnownHostsEntry | undefined {
  const response = invokeRemoteSubcommandSync<{ entry: RustKnownHostsEntry | null }>(
    'remote-ssh-protocol',
    { op: 'parse_known_hosts_line', line }
  )
  return response.entry ?? undefined
}

export function parseKnownHostsViaRust(contents: string): RustKnownHostsEntry[] {
  const response = invokeRemoteSubcommandSync<{ entries: RustKnownHostsEntry[] }>(
    'remote-ssh-protocol',
    { op: 'parse_known_hosts', contents }
  )
  return response.entries
}

export function matchKnownHostsViaRust(
  entries: readonly RustKnownHostsEntry[],
  query: RustKnownHostsQuery
): KnownHostsOutcome {
  const response = invokeRemoteSubcommandSync<{ outcome: KnownHostsOutcome }>(
    'remote-ssh-protocol',
    { op: 'match_known_hosts', entries, query }
  )
  return response.outcome
}

export function orderServerHostKeyAlgorithmsViaRust(
  entries: readonly RustKnownHostsEntry[],
  host: string,
  port: number,
  supported: readonly string[],
  storedKeyTypes: readonly string[] = [],
  isHostKeyAlias = false
): string[] | undefined {
  const response = invokeRemoteSubcommandSync<{ ordered: string[] | null }>('remote-ssh-protocol', {
    op: 'order_server_host_key_algorithms',
    entries,
    host,
    port,
    supported,
    storedKeyTypes,
    isHostKeyAlias
  })
  return response.ordered ?? undefined
}

export function decideHostKeyViaRust(input: HostKeyDecisionInput): HostKeyDecision {
  return invokeRemoteSubcommandSync<HostKeyDecision>('remote-ssh-protocol', {
    op: 'decide_host_key',
    input
  })
}

export function encodePosixPrintfRecordsViaRust(command: string): string[] {
  const response = invokeRemoteSubcommandSync<{ records: string[] }>('remote-ssh-protocol', {
    op: 'encode_posix_printf_records',
    command
  })
  return response.records
}

export function wrapRemoteCommandForPosixShellViaRust(command: string, compress = true): string {
  const response = invokeRemoteSubcommandSync<{ wrapped: string }>('remote-ssh-protocol', {
    op: 'wrap_posix_command',
    command,
    compress
  })
  return response.wrapped
}
