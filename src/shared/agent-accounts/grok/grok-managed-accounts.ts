/** Grok (xAI) accounts saved by Tavro: each one owns an isolated GROK_HOME directory. */

export const GROK_SYSTEM_DEFAULT_ACCOUNT_ID = 'system-default'

/** Why: mirrors the account folder name rule used by the Claude/Codex profile folders. */
export const GROK_ACCOUNT_ID_PATTERN = /^[a-zA-Z0-9_-]+$/

export type GrokManagedAccount = {
  id: string
  email: string
  userId: string | null
  teamId: string | null
  /** Absolute GROK_HOME directory holding this account's auth.json. */
  managedHomePath: string
  createdAt: number
  updatedAt: number
  lastAuthenticatedAt: number
}

export type GrokManagedAccountSummary = {
  id: string
  email: string
  /** The name the user gave this account; the email stays its sign-in identity. */
  displayName?: string
  userId: string | null
  teamId: string | null
  createdAt: number
  updatedAt: number
  lastAuthenticatedAt: number
  /** The saved folder holds no readable login any more; it needs signing in again. */
  needsSignIn?: true
  /** Access token expiry is missing or already past. */
  tokenExpired?: true
  /** Unix ms when the stored access token expires, when the file reports one. */
  expiresAtMs?: number | null
}

/** The login currently held by the host's own ~/.grok (or GROK_HOME env) entry. */
export type GrokSystemDefaultIdentity = {
  hasAuth: boolean
  email: string | null
  userId: string | null
  teamId: string | null
  tokenFresh: boolean
}

export type GrokRateLimitAccountsState = {
  accounts: GrokManagedAccountSummary[]
  activeAccountId: string | null
  systemDefault: GrokSystemDefaultIdentity
}

export type GrokAddAccountResult =
  | { outcome: 'added'; state: GrokRateLimitAccountsState }
  | { outcome: 'cancelled'; state: GrokRateLimitAccountsState }
  | {
      outcome: 'cliMissing'
      state: GrokRateLimitAccountsState
      installCommand: string
      docsUrl: string
    }
  | { outcome: 'failed'; state: GrokRateLimitAccountsState; error: string }

/** What a `grok login` wait can observe. */
export type GrokLoginProgress = 'starting' | 'waitingForBrowser' | 'finishing'

export type GrokLoginState =
  | { status: 'idle' }
  | { status: 'running'; progress: GrokLoginProgress; authUrl: string | null }
  | { status: 'failed'; error: string }

export const GROK_ACCOUNTS_DIR_NAME = 'grok-accounts'

/** Login finishes in the browser; the wrapper exits right after writing auth.json. */
export const GROK_LOGIN_TIMEOUT_MS = 180_000

export const GROK_CLI_INSTALL_COMMAND = 'npm install -g @xai-official/grok'
export const GROK_CLI_DOCS_URL = 'https://docs.x.ai/build/overview'

/** Renderer channel: the in-flight Grok sign-in changed (progress, browser link, result). */
export const GROK_LOGIN_STATE_CHANGED_CHANNEL = 'grokAccounts:loginStateChanged'

/** GlobalSettings slice: each saved Grok account owns an isolated GROK_HOME. */
export type GrokManagedAccountsSettings = {
  grokManagedAccounts: GrokManagedAccount[]
  /** Null selects the host's own ~/.grok login (System default). */
  activeGrokManagedAccountId: string | null
}
