import { randomUUID } from 'node:crypto'
import type { BrowserPasswordImportSummary } from '../../shared/browser/passwords/browser-passwords-types'
import { rustPlanPasswordImportMerge } from './rust-password-vault-client'
import {
  sealBrowserVaultValue,
  unsealBrowserPassword,
  type BrowserPasswordStoreResult,
  type BrowserPasswordVaultState
} from './browser-password-vault-file'

export type BrowserPasswordImportRow = {
  /** Any URL; reduced to its origin, and rejected unless http(s). */
  origin: string
  username: string
  password: string
  note?: string
  createdAt?: number
}

/**
 * Adds rows that are new for their origin and username. A saved login with the same password is a
 * duplicate; with a different one it is a conflict and the saved password is kept.
 * `undecryptable` stays 0 for the Chromium reader to fill in.
 */
export function mergeBrowserPasswordImportRows(
  state: BrowserPasswordVaultState,
  rows: readonly BrowserPasswordImportRow[],
  now: number
): BrowserPasswordStoreResult<{
  state: BrowserPasswordVaultState
  summary: BrowserPasswordImportSummary
}> {
  const summary: BrowserPasswordImportSummary = {
    imported: 0,
    duplicates: 0,
    conflicts: 0,
    invalid: 0,
    undecryptable: 0
  }
  const entries = [...state.index.entries]
  const passwords = { ...state.passwords }
  const notes = { ...state.notes }
  const plan = rustPlanPasswordImportMerge(
    entries.map((entry) => ({ id: entry.id, origin: entry.origin, username: entry.username })),
    rows,
    now
  )

  for (const step of plan) {
    const row = rows[step.index]
    if (!row || step.action === 'invalid') {
      summary.invalid += 1
      continue
    }
    if (step.action === 'batch_duplicate') {
      summary.duplicates += 1
      continue
    }
    if (step.action === 'batch_conflict') {
      summary.conflicts += 1
      continue
    }
    if (step.action === 'existing_check' && step.existingId) {
      const saved = unsealBrowserPassword(state, step.existingId)
      if (!saved.ok) {
        return saved
      }
      if (saved.value === row.password) {
        summary.duplicates += 1
      } else {
        summary.conflicts += 1
      }
      continue
    }
    const origin = step.origin
    if (!origin) {
      summary.invalid += 1
      continue
    }
    const id = randomUUID()
    const sealed = sealBrowserVaultValue({ kind: 'password', id, origin }, row.password)
    if (!sealed.ok) {
      return sealed
    }
    entries.push({
      id,
      origin,
      username: row.username,
      createdAt: step.createdAt,
      updatedAt: now,
      lastUsedAt: null
    })
    passwords[id] = sealed.value
    if (row.note) {
      const sealedNote = sealBrowserVaultValue({ kind: 'note', id, origin }, row.note)
      if (!sealedNote.ok) {
        return sealedNote
      }
      notes[id] = sealedNote.value
    }
    summary.imported += 1
  }
  return {
    ok: true,
    value: { state: { index: { ...state.index, entries }, passwords, notes }, summary }
  }
}
