import type { BrowserPasswordFormKind } from '../../shared/browser/passwords/browser-passwords-types'
import { rustDecideBrowserPasswordSave } from './rust-password-vault-client'

export type BrowserPasswordSavedLogin = { id: string; username: string; password: string }

export type BrowserPasswordSaveDecision =
  | { kind: 'none'; usedEntryId: string | null }
  | { kind: 'save'; username: string; password: string }
  | { kind: 'update'; entryId: string; username: string; password: string }

/**
 * Chrome's save-or-update table for a login that succeeded, against the logins already saved for
 * the exact origin: a known pair only refreshes last-used, a known username with a new password is
 * an update, anything else is a new save.
 */
export function decideBrowserPasswordSave(input: {
  username: string | null
  password: string
  formKind: BrowserPasswordFormKind
  saved: BrowserPasswordSavedLogin[]
}): BrowserPasswordSaveDecision {
  return rustDecideBrowserPasswordSave(input)
}
