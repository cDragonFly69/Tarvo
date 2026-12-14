import { join } from 'node:path'
import { runProcess, runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../../rust-runtime/rust-runtime-path'
import type { SshConfigAliasClaims, SshConfigHost } from './ssh-config-parser'

const REMOTE_BRIDGE_TIMEOUT_MS = 10_000
const REMOTE_BRIDGE_MAX_OUTPUT_BYTES = 16 * 1024 * 1024

export class RustRemoteBridgeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RustRemoteBridgeError'
  }
}

export type RustParsedExecutionHost =
  | { kind: 'local'; id: 'local' }
  | { kind: 'ssh'; id: string; targetId: string }
  | { kind: 'runtime'; id: string; environmentId: string }

export type RustParseExecutionHostResult = {
  parsed: RustParsedExecutionHost | null
  canonicalId: string | null
  isLocal: boolean
  isRemote: boolean
  isUnresolvedOwner: boolean
  routable: boolean
  isRuntimeOwnedSshTarget: boolean
  isOwnedSshTarget: boolean
}

export type RustExecutionHostOwnerRow = {
  id: string
  connectionId?: string | null
  executionHostId?: string | null
}

export type RustWorktreeExecutionHostResolution =
  | {
      kind: 'resolved'
      hostId: string
      connectionId: string | null
      ownerIndex: number | null
    }
  | {
      kind: 'unresolved'
      reason: 'ambiguous' | 'unknown' | 'malformed'
    }

export type RustRemotePathValidationResult = {
  ok: boolean
  value?: string
  error?: string
}

export function resolveRemoteRustExecutable(): string {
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

export function invokeRemoteSubcommandSync<T>(
  subcommand:
    | 'remote-routing'
    | 'remote-ssh-config'
    | 'remote-ssh-protocol'
    | 'remote-ssh-scheduler'
    | 'remote-ssh-bridge',
  payload: Record<string, unknown>,
  executable = resolveRemoteRustExecutable()
): T {
  let result
  try {
    result = runProcessSync({
      program: executable,
      args: [subcommand],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: REMOTE_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: REMOTE_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustRemoteBridgeError(
      `tavro-rust ${subcommand} failed to launch (${executable}): ${detail}`
    )
  }

  if (result.timedOut) {
    throw new RustRemoteBridgeError(`tavro-rust ${subcommand} timed out`)
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new RustRemoteBridgeError(
      stderr || `tavro-rust ${subcommand} exited with status ${String(result.code)}`
    )
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust tavro-remote protocol JSON matches T.
    return JSON.parse(stdout) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustRemoteBridgeError(`Invalid JSON from tavro-rust ${subcommand}: ${detail}`)
  }
}

async function invokeRemoteSubcommandAsync<T>(
  subcommand:
    | 'remote-routing'
    | 'remote-ssh-config'
    | 'remote-ssh-protocol'
    | 'remote-ssh-scheduler'
    | 'remote-ssh-bridge',
  payload: Record<string, unknown>,
  executable = resolveRemoteRustExecutable()
): Promise<T> {
  let result
  try {
    result = await runProcess({
      program: executable,
      args: [subcommand],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: REMOTE_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: REMOTE_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustRemoteBridgeError(
      `tavro-rust ${subcommand} failed to launch (${executable}): ${detail}`
    )
  }

  if (result.timedOut) {
    throw new RustRemoteBridgeError(`tavro-rust ${subcommand} timed out`)
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new RustRemoteBridgeError(
      stderr || `tavro-rust ${subcommand} exited with status ${String(result.code)}`
    )
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust tavro-remote protocol JSON matches T.
    return JSON.parse(stdout) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustRemoteBridgeError(`Invalid JSON from tavro-rust ${subcommand}: ${detail}`)
  }
}

export function parseSshConfigViaRust(
  content: string,
  homeDir: string,
  programData: string | undefined = process.env.ProgramData,
  platform: NodeJS.Platform = process.platform,
  executable?: string
): SshConfigHost[] {
  const response = invokeRemoteSubcommandSync<{ hosts: SshConfigHost[] }>(
    'remote-ssh-config',
    {
      op: 'parse_config',
      content,
      homeDir,
      programData: programData ?? null,
      platform
    },
    executable
  )
  return response.hosts
}

export function parseSshConfigAliasClaimsViaRust(
  content: string,
  executable?: string
): SshConfigAliasClaims {
  return invokeRemoteSubcommandSync<SshConfigAliasClaims>(
    'remote-ssh-config',
    {
      op: 'parse_alias_claims',
      content
    },
    executable
  )
}

export function sshConfigMayClaimAliasViaRust(
  alias: string,
  claims: SshConfigAliasClaims | null,
  executable?: string
): boolean {
  const response = invokeRemoteSubcommandSync<{ claimed: boolean }>(
    'remote-ssh-config',
    {
      op: 'may_claim_alias',
      alias,
      claims
    },
    executable
  )
  return response.claimed
}

export function resolveSshConfigHomePathViaRust(
  filepath: string,
  homeDir: string,
  programData: string | undefined = process.env.ProgramData,
  platform: NodeJS.Platform = process.platform,
  executable?: string
): string {
  const response = invokeRemoteSubcommandSync<{ resolved: string }>(
    'remote-ssh-config',
    {
      op: 'expand_home_path',
      filepath,
      homeDir,
      programData: programData ?? null,
      platform
    },
    executable
  )
  return response.resolved
}

export function validateRemotePathViaRust(
  kind: 'segment' | 'home' | 'sftp_path' | 'sftp_quote',
  value: string,
  pathFlavor: 'posix' | 'windows' = 'posix',
  executable?: string
): RustRemotePathValidationResult {
  return invokeRemoteSubcommandSync<RustRemotePathValidationResult>(
    'remote-ssh-config',
    {
      op: 'validate_remote_path',
      kind,
      value,
      pathFlavor
    },
    executable
  )
}

export function parseExecutionHostIdViaRust(
  value: string | null | undefined,
  executable?: string
): RustParseExecutionHostResult {
  return invokeRemoteSubcommandSync<RustParseExecutionHostResult>(
    'remote-routing',
    {
      op: 'parse_host_id',
      value: value ?? null
    },
    executable
  )
}

export function parseExecutionHostIdViaRustAsync(
  value: string | null | undefined,
  executable?: string
): Promise<RustParseExecutionHostResult> {
  return invokeRemoteSubcommandAsync<RustParseExecutionHostResult>(
    'remote-routing',
    {
      op: 'parse_host_id',
      value: value ?? null
    },
    executable
  )
}

export function resolveWorktreeExecutionHostViaRust(
  repos: readonly RustExecutionHostOwnerRow[],
  worktreeRepoId: string,
  worktreeHostId?: string | null,
  executable?: string
): RustWorktreeExecutionHostResolution {
  return invokeRemoteSubcommandSync<RustWorktreeExecutionHostResolution>(
    'remote-routing',
    {
      op: 'resolve_worktree_host',
      repos,
      worktreeRepoId,
      worktreeHostId: worktreeHostId ?? null
    },
    executable
  )
}

export function resolveWorktreeExecutionHostViaRustAsync(
  repos: readonly RustExecutionHostOwnerRow[],
  worktreeRepoId: string,
  worktreeHostId?: string | null,
  executable?: string
): Promise<RustWorktreeExecutionHostResolution> {
  return invokeRemoteSubcommandAsync<RustWorktreeExecutionHostResolution>(
    'remote-routing',
    {
      op: 'resolve_worktree_host',
      repos,
      worktreeRepoId,
      worktreeHostId: worktreeHostId ?? null
    },
    executable
  )
}
