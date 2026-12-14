import { invokeRemoteSubcommandSync } from './rust-remote-ssh-bridge'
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

export function expandSshConfigIncludesViaRust(
  request: RustSshIncludeExpandRequest,
  executable?: string
): RustSshIncludeExpandResult {
  return invokeRemoteSubcommandSync<RustSshIncludeExpandResult>(
    'remote-ssh-protocol',
    { op: 'expand_includes', ...request },
    executable
  )
}

export function expandIdentityFileTokensViaRust(
  value: string,
  context: RustIdentityFileTokenContext,
  executable?: string
): string {
  const response = invokeRemoteSubcommandSync<{ expanded: string }>(
    'remote-ssh-protocol',
    { op: 'expand_identity_file_tokens', value, ...context },
    executable
  )
  return response.expanded
}

export function readHostKeyTypeViaRust(key: Buffer, executable?: string): string | undefined {
  const response = invokeRemoteSubcommandSync<{ keyType: string | null }>(
    'remote-ssh-protocol',
    { op: 'read_host_key_type', keyBase64: key.toString('base64') },
    executable
  )
  return response.keyType ?? undefined
}

export function formatHostKeyFingerprintViaRust(sha256Base64: string, executable?: string): string {
  const response = invokeRemoteSubcommandSync<{ fingerprint: string }>(
    'remote-ssh-protocol',
    { op: 'format_host_key_fingerprint', sha256Base64 },
    executable
  )
  return response.fingerprint
}

export function hostKeyFingerprintOfViaRust(key: Buffer, executable?: string): string {
  const response = invokeRemoteSubcommandSync<{ fingerprint: string }>(
    'remote-ssh-protocol',
    { op: 'host_key_fingerprint', keyBase64: key.toString('base64') },
    executable
  )
  return response.fingerprint
}

export function parseKnownHostsLineViaRust(
  line: string,
  executable?: string
): RustKnownHostsEntry | undefined {
  const response = invokeRemoteSubcommandSync<{ entry: RustKnownHostsEntry | null }>(
    'remote-ssh-protocol',
    { op: 'parse_known_hosts_line', line },
    executable
  )
  return response.entry ?? undefined
}

export function parseKnownHostsViaRust(
  contents: string,
  executable?: string
): RustKnownHostsEntry[] {
  const response = invokeRemoteSubcommandSync<{ entries: RustKnownHostsEntry[] }>(
    'remote-ssh-protocol',
    { op: 'parse_known_hosts', contents },
    executable
  )
  return response.entries
}

export function matchKnownHostsViaRust(
  entries: readonly RustKnownHostsEntry[],
  query: RustKnownHostsQuery,
  executable?: string
): KnownHostsOutcome {
  const response = invokeRemoteSubcommandSync<{ outcome: KnownHostsOutcome }>(
    'remote-ssh-protocol',
    { op: 'match_known_hosts', entries, query },
    executable
  )
  return response.outcome
}

export function orderServerHostKeyAlgorithmsViaRust(
  entries: readonly RustKnownHostsEntry[],
  host: string,
  port: number,
  supported: readonly string[],
  storedKeyTypes: readonly string[] = [],
  isHostKeyAlias = false,
  executable?: string
): string[] | undefined {
  const response = invokeRemoteSubcommandSync<{ ordered: string[] | null }>(
    'remote-ssh-protocol',
    {
      op: 'order_server_host_key_algorithms',
      entries,
      host,
      port,
      supported,
      storedKeyTypes,
      isHostKeyAlias
    },
    executable
  )
  return response.ordered ?? undefined
}

export function decideHostKeyViaRust(
  input: HostKeyDecisionInput,
  executable?: string
): HostKeyDecision {
  return invokeRemoteSubcommandSync<HostKeyDecision>(
    'remote-ssh-protocol',
    { op: 'decide_host_key', input },
    executable
  )
}

export function encodePosixPrintfRecordsViaRust(command: string, executable?: string): string[] {
  const response = invokeRemoteSubcommandSync<{ records: string[] }>(
    'remote-ssh-protocol',
    { op: 'encode_posix_printf_records', command },
    executable
  )
  return response.records
}

export function wrapRemoteCommandForPosixShellViaRust(
  command: string,
  compress = true,
  executable?: string
): string {
  const response = invokeRemoteSubcommandSync<{ wrapped: string }>(
    'remote-ssh-protocol',
    { op: 'wrap_posix_command', command, compress },
    executable
  )
  return response.wrapped
}
