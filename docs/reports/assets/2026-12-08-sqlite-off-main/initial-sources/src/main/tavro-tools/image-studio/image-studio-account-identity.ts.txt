import type { StudioCodexAccount } from './image-studio-accounts'
import { redactString } from '../../../shared/observability/redactor'

export function studioAccountName(
  account: Pick<StudioCodexAccount, 'id' | 'email' | 'displayName'>
): string {
  return account.displayName || account.email || account.id
}

export function studioAccountIdentity(
  account: Pick<StudioCodexAccount, 'id' | 'email' | 'providerAccountId'>
): string {
  return account.email.trim().toLowerCase() || account.providerAccountId || account.id
}

export function imageFailureDetail(error: unknown): string {
  return redactString(error instanceof Error ? error.message : String(error)).slice(0, 800)
}
