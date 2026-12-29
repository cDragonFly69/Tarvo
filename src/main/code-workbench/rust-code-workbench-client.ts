import { callRustInprocess } from '../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../shared/errors/error-message'
import type {
  CodeServerCommand,
  CodeServerOpenRequest
} from '../../shared/code-workbench/code-server-api'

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
    super(`tavro-rust desktop-code-workbench failed: ${detail}`)
    this.name = 'CodeWorkbenchRustUnavailableError'
  }
}

type CodeWorkbenchResponse = {
  ok: boolean
  result?: unknown
  error?: string
}

function invokeCodeWorkbenchSync(payload: Record<string, unknown>): unknown {
  let parsed: CodeWorkbenchResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-code-workbench emits CodeWorkbenchResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-code-workbench', `${JSON.stringify(payload)}\n`)
    ) as CodeWorkbenchResponse
  } catch (error) {
    throw new CodeWorkbenchRustUnavailableError(errorMessage(error))
  }

  if (!parsed.ok) {
    throw new CodeWorkbenchRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed.result
}

export function rustValidateCodeServerOrigin(origin: string): number {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_origin returns { valid, port?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'validate_origin', origin }) as {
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

export function rustValidateCodeServerPortJson(contents: string): number {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_port_json returns { valid, port?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'validate_port_json', contents }) as {
    valid: boolean
    port?: number
    error?: string
  }
  if (!res.valid || typeof res.port !== 'number') {
    throw new Error(res.error ?? 'The saved Code workspace port is invalid.')
  }
  return res.port
}

export function rustParseCodeAuthCookie(headers: readonly string[]): RustCodeAuthCookie {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_auth_cookie returns { valid, cookie?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'parse_auth_cookie', headers: [...headers] }) as {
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
  token: string
): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust accepts_bridge_upgrade returns { accepted: boolean }.
  const res = invokeCodeWorkbenchSync({
    op: 'accepts_bridge_upgrade',
    url: url ?? null,
    origin: origin ?? null,
    token
  }) as { accepted: boolean }
  return Boolean(res.accepted)
}

export function rustValidateCodeSessionId(value: unknown): string {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_session_id returns { valid, sessionId?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'validate_session_id', value: value ?? null }) as {
    valid: boolean
    sessionId?: string
    error?: string
  }
  if (!res.valid || typeof res.sessionId !== 'string') {
    throw new Error(res.error ?? 'Invalid Code session identity.')
  }
  return res.sessionId
}

export function rustParseCodeServerOpenRequest(value: unknown): CodeServerOpenRequest {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_open_request returns { valid, request?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'parse_open_request', value: value ?? null }) as {
    valid: boolean
    request?: CodeServerOpenRequest
    error?: string
  }
  if (!res.valid || !res.request) {
    throw new Error(res.error ?? 'Invalid Code workspace request.')
  }
  return res.request
}

export function rustParseCodeServerCommand(value: unknown): CodeServerCommand {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_command returns { valid, command?, error? }.
  const res = invokeCodeWorkbenchSync({ op: 'parse_command', value: value ?? null }) as {
    valid: boolean
    command?: CodeServerCommand
    error?: string
  }
  if (!res.valid || !res.command) {
    throw new Error(res.error ?? 'Invalid Code workspace command.')
  }
  return res.command
}

export function rustIsCodeWorkspaceNavigation(url: string, origin: string, root: string): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust is_workspace_navigation returns { allowed: boolean }.
  const res = invokeCodeWorkbenchSync({ op: 'is_workspace_navigation', url, origin, root }) as {
    allowed: boolean
  }
  return Boolean(res.allowed)
}

export function rustValidateCodeExtensionState(
  message: unknown,
  expectedRoot: string
): { valid: boolean; ready?: boolean; error?: string } {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_extension_state returns { valid, ready?, error? }.
  return invokeCodeWorkbenchSync({
    op: 'validate_extension_state',
    message: message ?? null,
    expectedRoot
  }) as { valid: boolean; ready?: boolean; error?: string }
}

export function rustValidateCodeExtensionManifest(
  rawJson: string
): RustCodeExtensionManifestSummary {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_extension_manifest returns RustCodeExtensionManifestSummary.
  return invokeCodeWorkbenchSync({
    op: 'validate_extension_manifest',
    rawJson
  }) as RustCodeExtensionManifestSummary
}
