import { callRustInprocess } from '../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../shared/errors/error-message'
import type { BrowserPasswordFormKind } from '../../shared/browser/passwords/browser-passwords-types'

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
    super(`tavro-rust desktop-password-vault failed: ${detail}`)
    this.name = 'PasswordVaultRustUnavailableError'
  }
}

type PasswordVaultResponse = {
  ok: boolean
  result?: unknown
  error?: string
}

function invokePasswordVaultSync(payload: Record<string, unknown>): unknown {
  let parsed: PasswordVaultResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-password-vault emits PasswordVaultResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-password-vault', `${JSON.stringify(payload)}\n`)
    ) as PasswordVaultResponse
  } catch (error) {
    throw new PasswordVaultRustUnavailableError(errorMessage(error))
  }

  if (!parsed.ok) {
    throw new PasswordVaultRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed.result
}

export function rustToBrowserPasswordOrigin(url: string): string | null {
  const res = invokePasswordVaultSync({ op: 'to_origin', url })
  return typeof res === 'string' ? res : null
}

export function rustRegistrableDomainOf(origin: string): string | null {
  const res = invokePasswordVaultSync({ op: 'registrable_domain', origin })
  return typeof res === 'string' ? res : null
}

export function rustMatchBrowserPasswordEntries(
  entries: readonly RustPasswordMatchCandidate[],
  pageOrigin: string
): RustPasswordMatchesResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust match_entries returns RustPasswordMatchesResult.
  return invokePasswordVaultSync({
    op: 'match_entries',
    entries: [...entries],
    pageOrigin
  }) as RustPasswordMatchesResult
}

export function rustParseBrowserPasswordCsv(text: string): RustPasswordCsvParseResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust parse_csv returns RustPasswordCsvParseResult.
  return invokePasswordVaultSync({ op: 'parse_csv', text }) as RustPasswordCsvParseResult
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
  now: number
): RustPasswordImportMergeAction[] {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust plan_import_merge returns RustPasswordImportMergeAction[].
  return invokePasswordVaultSync({
    op: 'plan_import_merge',
    existing: [...existing],
    rows: [...rows],
    now
  }) as RustPasswordImportMergeAction[]
}

export function rustDecideBrowserPasswordSave(input: {
  username: string | null
  password: string
  formKind: BrowserPasswordFormKind
  saved: readonly { id: string; username: string; password: string }[]
}): RustPasswordSaveDecision {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust decide_save returns RustPasswordSaveDecision.
  return invokePasswordVaultSync({
    op: 'decide_save',
    username: input.username,
    password: input.password,
    formKind: input.formKind,
    saved: [...input.saved]
  }) as RustPasswordSaveDecision
}

export function rustValidateVaultEnvelope(rawJson: string): RustVaultValidationResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_vault_envelope returns RustVaultValidationResult.
  return invokePasswordVaultSync({
    op: 'validate_vault_envelope',
    rawJson
  }) as RustVaultValidationResult
}

export function rustValidateVaultIndex(rawJson: string): RustVaultValidationResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust validate_vault_index returns RustVaultValidationResult.
  return invokePasswordVaultSync({
    op: 'validate_vault_index',
    rawJson
  }) as RustVaultValidationResult
}
