import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import type { CodexSystemDefaultIdentity } from '../../../shared/agent-accounts/managed-account-types'
import {
  readCodexAuthIdentity,
  type CodexAuthIdentity as ResolvedCodexIdentity
} from './codex-auth-identity'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../managed-homes/host-codex-managed-home-ownership'
import { parseCodexAccountMetadataViaRust } from '../../rate-limits/rust-account-projection-client'

const PROVIDERS_WITHOUT_OPENAI_AUTH = new Set([
  'amazon-bedrock',
  'amazon-bedrock-runtime',
  'gcp',
  'ollama',
  'lmstudio'
])
const API_KEY_AUTH_MODES = new Set(['apikey', 'bedrockApiKey', 'bedrockAccessKeys'])

function nonEmptyField(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function hasNonEmptyStringValue(value: unknown): boolean {
  if (nonEmptyField(value)) {
    return true
  }
  if (Array.isArray(value)) {
    return value.some(hasNonEmptyStringValue)
  }
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some(hasNonEmptyStringValue)
  }
  return false
}

export function resolveStoredAuthMode(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }
  const auth = parsed as Record<string, unknown>
  if (auth.auth_mode != null) {
    return typeof auth.auth_mode === 'string' ? auth.auth_mode : null
  }
  // Empty credential fields (e.g. OPENAI_API_KEY: "") must not turn a token login into API-key mode.
  if (nonEmptyField(auth.personal_access_token)) {
    return 'personalAccessToken'
  }
  // Bedrock credentials are stored either as a string or as a Record with non-empty string fields.
  if (hasNonEmptyStringValue(auth.bedrock_api_key)) {
    return 'bedrockApiKey'
  }
  if (hasNonEmptyStringValue(auth.bedrock_access_keys)) {
    return 'bedrockAccessKeys'
  }
  if (nonEmptyField(auth.OPENAI_API_KEY)) {
    return 'apikey'
  }
  return 'chatgpt'
}

function hasChatGptTokenIdentity(mode: string | null): boolean {
  return mode === 'chatgpt' || mode === 'chatgptAuthTokens'
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function parseJwtClaimsLocal(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length < 2) {
    return null
  }
  try {
    return asRecord(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8')))
  } catch {
    return null
  }
}

export class CodexAccountIdentity {
  constructor(
    private readonly assertManagedHomePath: (
      candidatePath: string,
      expectedAccountId?: string
    ) => string | Promise<string>
  ) {}

  async readFromHome(
    managedHomePath: string,
    expectedAccountId: string
  ): Promise<ResolvedCodexIdentity> {
    const trustedHomePath = await this.assertManagedHomePath(managedHomePath, expectedAccountId)
    const authFilePath = join(trustedHomePath, 'auth.json')
    let contents: string
    try {
      contents = readFileSync(authFilePath, 'utf-8')
    } catch (error) {
      if (isDefinitiveAbsence(error)) {
        throw error
      }
      throw new ManagedCodexHomeTemporarilyUnavailableError(undefined, { cause: error })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(contents)
    } catch {
      throw new Error('Codex auth.json is corrupt or not valid JSON')
    }
    const mode = resolveStoredAuthMode(parsed)
    const raw =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null
    const tokens =
      raw?.tokens && typeof raw.tokens === 'object' && !Array.isArray(raw.tokens)
        ? (raw.tokens as Record<string, unknown>)
        : null
    const idToken =
      typeof tokens?.id_token === 'string'
        ? tokens.id_token
        : typeof tokens?.idToken === 'string'
          ? tokens.idToken
          : null
    const payload = idToken ? parseJwtClaimsLocal(idToken) : null
    const authClaims = asRecord(payload?.['https://api.openai.com/auth'])
    const profileClaims = asRecord(payload?.['https://api.openai.com/profile'])
    const meta = await parseCodexAccountMetadataViaRust({
      authMode: mode,
      email: asString(payload?.email),
      profileEmail: asString(profileClaims?.email),
      tokenAccountId: asString(tokens?.account_id) ?? asString(tokens?.accountId),
      chatgptAccountId: asString(authClaims?.chatgpt_account_id),
      payloadChatgptAccountId: asString(payload?.chatgpt_account_id),
      workspaceName: asString(authClaims?.workspace_name),
      profileWorkspaceName: asString(profileClaims?.workspace_name),
      chatgptPlanType: asString(authClaims?.chatgpt_plan_type),
      workspaceAccountId: asString(authClaims?.workspace_account_id)
    })
    return {
      email: meta.email,
      providerAccountId: meta.providerAccountId,
      workspaceLabel: meta.workspaceLabel,
      workspaceAccountId: meta.workspaceAccountId
    }
  }

  /** `trustedHomePath` has already passed the managed-home ownership check. */
  readFromTrustedHome(trustedHomePath: string): ResolvedCodexIdentity {
    const authFilePath = join(trustedHomePath, 'auth.json')
    let contents: string
    try {
      contents = readFileSync(authFilePath, 'utf-8')
    } catch (error) {
      // Preserve authenticated homes during rollback when credential reads fail transiently.
      if (isDefinitiveAbsence(error)) {
        throw error
      }
      throw new ManagedCodexHomeTemporarilyUnavailableError(undefined, { cause: error })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(contents)
    } catch {
      // Raw SyntaxError messages may expose credential bytes.
      throw new Error('Codex auth.json is corrupt or not valid JSON')
    }
    if (!hasChatGptTokenIdentity(resolveStoredAuthMode(parsed))) {
      return {
        email: null,
        providerAccountId: null,
        workspaceLabel: null,
        workspaceAccountId: null
      }
    }
    const identity = readCodexAuthIdentity(contents)
    if (!identity) {
      return {
        email: null,
        providerAccountId: null,
        workspaceLabel: null,
        workspaceAccountId: null
      }
    }
    return identity
  }

  // Resolve the system default live from ~/.codex rather than stored managed-account identity.
  async resolveSystemDefault(provider: string | null): Promise<CodexSystemDefaultIdentity> {
    const usesProviderAuth = provider !== null && PROVIDERS_WITHOUT_OPENAI_AUTH.has(provider)
    let contents: string
    try {
      contents = await readFile(join(homedir(), '.codex', 'auth.json'), 'utf-8')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        // Environment API keys can authenticate without an auth.json file.
        return this.systemDefaultIdentity(
          false,
          usesProviderAuth || this.hasEnvApiKey() ? 'api-key' : 'none'
        )
      }
      console.warn(
        '[codex-accounts] Failed to read system-default Codex identity',
        code ?? 'unknown-error'
      )
      return this.systemDefaultIdentity(true, usesProviderAuth ? 'api-key' : 'none')
    }

    if (usesProviderAuth) {
      return this.systemDefaultIdentity(true, 'api-key')
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(contents)
    } catch {
      // Keep malformed credentials out of parser error logs.
      console.warn('[codex-accounts] System-default Codex auth is not valid JSON')
      return this.systemDefaultIdentity(true, 'none')
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      console.warn('[codex-accounts] System-default Codex auth has an unexpected format')
      return this.systemDefaultIdentity(true, 'none')
    }
    const mode = resolveStoredAuthMode(parsed)
    if (!mode || API_KEY_AUTH_MODES.has(mode)) {
      return this.systemDefaultIdentity(true, mode ? 'api-key' : 'none')
    }

    const identity = hasChatGptTokenIdentity(mode) ? readCodexAuthIdentity(contents) : null
    return {
      hasAuth: true,
      authKind: 'oauth',
      email: identity?.email ?? null,
      providerAccountId: identity?.providerAccountId ?? null,
      workspaceAccountId: identity?.workspaceAccountId ?? null,
      workspaceLabel: identity?.workspaceLabel ?? null
    }
  }

  private systemDefaultIdentity(
    hasAuth: boolean,
    authKind: CodexSystemDefaultIdentity['authKind']
  ): CodexSystemDefaultIdentity {
    return {
      hasAuth,
      authKind,
      email: null,
      providerAccountId: null,
      workspaceAccountId: null,
      workspaceLabel: null
    }
  }

  private hasEnvApiKey(): boolean {
    const key = process.env.OPENAI_API_KEY
    return typeof key === 'string' && key.trim() !== ''
  }
}
