import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import type {
  CodeServerCommand,
  CodeServerOpenRequest
} from '../../shared/code-workbench/code-server-api'

const CODE_WORKBENCH_BRIDGE_TIMEOUT_MS = 5_000
const CODE_WORKBENCH_BRIDGE_MAX_OUTPUT_BYTES = 1024 * 1024

export type RustCodeAuthCookie = {
  name: string
  value: string
}

export type RustCodeExtensionManifestSummary = {
  valid: boolean
  id?: string
  version?: string
  reason?: string
}

export class CodeWorkbenchRustUnavailableError extends Error {
  readonly code = 'CODE_WORKBENCH_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-code-workbench is unavailable: ${detail}`)
    this.name = 'CodeWorkbenchRustUnavailableError'
  }
}

export function resolveCodeWorkbenchRustExecutable(executable?: string): string {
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

type CodeWorkbenchResponse = {
  ok: boolean
  result?: unknown
  error?: string
}

function invokeCodeWorkbenchSync(payload: Record<string, unknown>, executable?: string): unknown {
  const binaryPath = resolveCodeWorkbenchRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new CodeWorkbenchRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-code-workbench'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: CODE_WORKBENCH_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: CODE_WORKBENCH_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new CodeWorkbenchRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new CodeWorkbenchRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new CodeWorkbenchRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: CodeWorkbenchResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-code-workbench emits CodeWorkbenchResponse JSON.
    parsed = JSON.parse(stdout) as CodeWorkbenchResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new CodeWorkbenchRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new CodeWorkbenchRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed.result
}

export function rustValidateCodeServerOrigin(origin: string, executable?: string): number {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_origin returns { valid, port?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'validate_origin', origin }, executable) as {
    valid: boolean
    port?: number
    error?: string
  }
  if (!res.valid || typeof res.port !== 'number') {
    throw new Error(
      res.error ?? 'The Code workspace requires a loopback origin with an assigned port.'
    )
  }
  return res.port
}

export function rustValidateCodeServerPortJson(contents: string, executable?: string): number {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_port_json returns { valid, port?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'validate_port_json', contents }, executable) as {
    valid: boolean
    port?: number
    error?: string
  }
  if (!res.valid || typeof res.port !== 'number') {
    throw new Error(res.error ?? 'The saved Code workspace port is invalid.')
  }
  return res.port
}

export function rustParseCodeAuthCookie(
  headers: readonly string[],
  executable?: string
): RustCodeAuthCookie {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_auth_cookie returns { valid, cookie?, error? }.
  const res = invokeCodeWorkbenchSync(
    { op: 'parse_auth_cookie', headers: [...headers] },
    executable
  ) as {
    valid: boolean
    cookie?: RustCodeAuthCookie
    error?: string
  }
  if (!res.valid || !res.cookie) {
    throw new Error(
      res.error ?? 'The local Code server did not issue an authenticated session cookie.'
    )
  }
  return res.cookie
}

export function rustAcceptsCodeBridgeUpgrade(
  url: string | undefined,
  origin: string | undefined,
  token: string,
  executable?: string
): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust accepts_bridge_upgrade returns { accepted: boolean }.
  const res = invokeCodeWorkbenchSync(
    { op: 'accepts_bridge_upgrade', url: url ?? null, origin: origin ?? null, token },
    executable
  ) as { accepted: boolean }
  return Boolean(res.accepted)
}

export function rustValidateCodeSessionId(value: unknown, executable?: string): string {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_session_id returns { valid, sessionId?, error? }.
  const res = invokeCodeWorkbenchSync(
    { op: 'validate_session_id', value: value ?? null },
    executable
  ) as {
    valid: boolean
    sessionId?: string
    error?: string
  }
  if (!res.valid || typeof res.sessionId !== 'string') {
    throw new Error(res.error ?? 'Invalid Code session identity.')
  }
  return res.sessionId
}

export function rustParseCodeServerOpenRequest(
  value: unknown,
  executable?: string
): CodeServerOpenRequest {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_open_request returns { valid, request?, error? }.
  const res = invokeCodeWorkbenchSync(
    { op: 'parse_open_request', value: value ?? null },
    executable
  ) as {
    valid: boolean
    request?: CodeServerOpenRequest
    error?: string
  }
  if (!res.valid || !res.request) {
    throw new Error(res.error ?? 'Invalid Code workspace request.')
  }
  return res.request
}

export function rustParseCodeServerCommand(value: unknown, executable?: string): CodeServerCommand {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_command returns { valid, command?, error? }.
  const res = invokeCodeWorkbenchSync(
    { op: 'parse_command', value: value ?? null },
    executable
  ) as {
    valid: boolean
    command?: CodeServerCommand
    error?: string
  }
  if (!res.valid || !res.command) {
    throw new Error(res.error ?? 'Invalid Code workspace command.')
  }
  return res.command
}

export function rustIsCodeWorkspaceNavigation(
  url: string,
  origin: string,
  root: string,
  executable?: string
): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust is_workspace_navigation returns { allowed: boolean }.
  const res = invokeCodeWorkbenchSync(
    { op: 'is_workspace_navigation', url, origin, root },
    executable
  ) as { allowed: boolean }
  return Boolean(res.allowed)
}

export function rustPathInsideCodeWorkspace(
  root: string,
  candidate: string,
  executable?: string
): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust path_inside_workspace returns { inside: boolean }.
  const res = invokeCodeWorkbenchSync(
    { op: 'path_inside_workspace', root, candidate },
    executable
  ) as { inside: boolean }
  return Boolean(res.inside)
}

export function rustValidateCodeExtensionState(
  message: unknown,
  expectedRoot: string,
  executable?: string
): { valid: boolean; ready?: boolean; error?: string } {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_extension_state returns { valid, ready?, error? }.
  return invokeCodeWorkbenchSync(
    { op: 'validate_extension_state', message: message ?? null, expectedRoot },
    executable
  ) as { valid: boolean; ready?: boolean; error?: string }
}

export function rustValidateCodeExtensionManifest(
  rawJson: string,
  executable?: string
): RustCodeExtensionManifestSummary {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_extension_manifest returns RustCodeExtensionManifestSummary.
  return invokeCodeWorkbenchSync(
    { op: 'validate_extension_manifest', rawJson },
    executable
  ) as RustCodeExtensionManifestSummary
}
