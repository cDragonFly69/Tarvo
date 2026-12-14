import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import type { BrowserPasswordFormKind } from '../../shared/browser/passwords/browser-passwords-types'

const PASSWORD_VAULT_BRIDGE_TIMEOUT_MS = 5_000
const PASSWORD_VAULT_BRIDGE_MAX_OUTPUT_BYTES = 4 * 1024 * 1024

export type RustPasswordMatchCandidate = {
  id: string
  origin: string
  updatedAt: number
  lastUsedAt: number | null
}

export type RustPasswordMatchesResult = {
  exactIds: string[]
  sameSiteIds: string[]
}

export type RustPasswordCsvRow = {
  url: string
  username: string
  password: string
  note: string
  name: string
}

export type RustPasswordCsvParseResult = {
  rows: RustPasswordCsvRow[]
  invalid: number
  error?: 'too-large' | 'too-many-rows' | 'missing-columns'
}

export type RustPasswordImportMergeAction = {
  index: number
  action: 'invalid' | 'existing_check' | 'batch_duplicate' | 'batch_conflict' | 'insert'
  origin: string | null
  existingId: string | null
  batchDuplicateOfIndex: number | null
  createdAt: number
}

export type RustPasswordSaveDecision =
  | { kind: 'none'; usedEntryId: string | null }
  | { kind: 'save'; username: string; password: string }
  | { kind: 'update'; entryId: string; username: string; password: string }

export type RustVaultValidationResult = {
  valid: boolean
  reason?: string
}

export class PasswordVaultRustUnavailableError extends Error {
  readonly code = 'PASSWORD_VAULT_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-password-vault is unavailable: ${detail}`)
    this.name = 'PasswordVaultRustUnavailableError'
  }
}

export function resolvePasswordVaultRustExecutable(executable?: string): string {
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

type PasswordVaultResponse = {
  ok: boolean
  result?: unknown
  error?: string
}

function invokePasswordVaultSync(payload: Record<string, unknown>, executable?: string): unknown {
  const binaryPath = resolvePasswordVaultRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new PasswordVaultRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-password-vault'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: PASSWORD_VAULT_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: PASSWORD_VAULT_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PasswordVaultRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new PasswordVaultRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new PasswordVaultRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: PasswordVaultResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-password-vault emits PasswordVaultResponse JSON.
    parsed = JSON.parse(stdout) as PasswordVaultResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PasswordVaultRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new PasswordVaultRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed.result
}

export function rustToBrowserPasswordOrigin(url: string, executable?: string): string | null {
  const res = invokePasswordVaultSync({ op: 'to_origin', url }, executable)
  return typeof res === 'string' ? res : null
}

export function rustRegistrableDomainOf(origin: string, executable?: string): string | null {
  const res = invokePasswordVaultSync({ op: 'registrable_domain', origin }, executable)
  return typeof res === 'string' ? res : null
}

export function rustMatchBrowserPasswordEntries(
  entries: readonly RustPasswordMatchCandidate[],
  pageOrigin: string,
  executable?: string
): RustPasswordMatchesResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust match_entries returns RustPasswordMatchesResult.
  return invokePasswordVaultSync(
    { op: 'match_entries', entries: [...entries], pageOrigin },
    executable
  ) as RustPasswordMatchesResult
}

export function rustParseBrowserPasswordCsv(
  text: string,
  executable?: string
): RustPasswordCsvParseResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_csv returns RustPasswordCsvParseResult.
  return invokePasswordVaultSync(
    { op: 'parse_csv', text },
    executable
  ) as RustPasswordCsvParseResult
}

export function rustPlanPasswordImportMerge(
  existing: readonly { id: string; origin: string; username: string }[],
  rows: readonly {
    origin: string
    username: string
    password: string
    note?: string
    createdAt?: number
  }[],
  now: number,
  executable?: string
): RustPasswordImportMergeAction[] {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust plan_import_merge returns RustPasswordImportMergeAction[].
  return invokePasswordVaultSync(
    { op: 'plan_import_merge', existing: [...existing], rows: [...rows], now },
    executable
  ) as RustPasswordImportMergeAction[]
}

export function rustDecideBrowserPasswordSave(
  input: {
    username: string | null
    password: string
    formKind: BrowserPasswordFormKind
    saved: readonly { id: string; username: string; password: string }[]
  },
  executable?: string
): RustPasswordSaveDecision {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust decide_save returns RustPasswordSaveDecision.
  return invokePasswordVaultSync(
    {
      op: 'decide_save',
      username: input.username,
      password: input.password,
      formKind: input.formKind,
      saved: [...input.saved]
    },
    executable
  ) as RustPasswordSaveDecision
}

export function rustValidateVaultEnvelope(
  rawJson: string,
  executable?: string
): RustVaultValidationResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_vault_envelope returns RustVaultValidationResult.
  return invokePasswordVaultSync(
    { op: 'validate_vault_envelope', rawJson },
    executable
  ) as RustVaultValidationResult
}

export function rustValidateVaultIndex(
  rawJson: string,
  executable?: string
): RustVaultValidationResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_vault_index returns RustVaultValidationResult.
  return invokePasswordVaultSync(
    { op: 'validate_vault_index', rawJson },
    executable
  ) as RustVaultValidationResult
}
