import {
  parseAntigravityNativeCredential,
  type AntigravityNativeCredential
} from './native-credential-codec'
import type { AntigravityAccountVault, StoredAntigravityAccount } from './native-account-store'

export type AntigravityGatewayOAuthCredential = {
  id: string
  email?: string
  accessToken: string
  refreshToken: string | null
}

export function matchesAntigravityAccount(
  account: StoredAntigravityAccount,
  current: AntigravityNativeCredential,
  parseCredential = parseAntigravityNativeCredential
): boolean {
  if (current.identity && account.subject) {
    return account.subject === current.identity.subject && account.authMethod === current.authMethod
  }
  // agy's token refresh stores no id_token but keeps the grant's refresh token.
  if (
    current.refreshToken &&
    account.authMethod === current.authMethod &&
    parseCredential(account.credentials).refreshToken === current.refreshToken
  ) {
    return true
  }
  return account.credentials === current.contents
}

export function extractAntigravityGatewayCredentials(
  vault: AntigravityAccountVault,
  current: AntigravityNativeCredential | null,
  matches: (account: StoredAntigravityAccount, login: AntigravityNativeCredential) => boolean,
  parse: (contents: string) => AntigravityNativeCredential = parseAntigravityNativeCredential
): AntigravityGatewayOAuthCredential[] {
  const entries: AntigravityGatewayOAuthCredential[] = []
  for (const account of vault.accounts) {
    try {
      const parsed = parse(account.credentials)
      if (!parsed.accessToken) {
        continue
      }
      entries.push({
        id: account.id,
        email: account.email ?? undefined,
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken ?? null
      })
    } catch {
      // Ignore unreadable vault entries.
    }
  }
  if (current?.accessToken && !vault.accounts.some((entry) => matches(entry, current))) {
    entries.push({
      id: 'current',
      email: current.identity?.email ?? undefined,
      accessToken: current.accessToken,
      refreshToken: current.refreshToken ?? null
    })
  }
  return entries
}
