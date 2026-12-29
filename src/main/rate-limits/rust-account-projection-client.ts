import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import type {
  CcSwitchApp,
  CcSwitchNativeAccount,
  CcSwitchProvider,
  SessionEffectiveRouteResolution
} from '../../shared/cc-switch/cc-switch-types'
import {
  callRustQuotaCatalog,
  type RustQuotaCatalogClientOptions
} from './rust-quota-catalog-process'

export type AccountFingerprintInput = {
  provider: string
  subject?: string | null
  providerAccountId?: string | null
  workspaceAccountId?: string | null
  organizationUuid?: string | null
  email?: string | null
}

export type AccountFingerprint = {
  provider: string
  fingerprint: string | null
  strength: 'strong' | 'email-only' | 'unknown'
  normalizedEmail: string | null
}

export type CodexAccountMetadataInput = {
  authMode?: string | null
  email?: string | null
  profileEmail?: string | null
  tokenAccountId?: string | null
  chatgptAccountId?: string | null
  payloadChatgptAccountId?: string | null
  workspaceName?: string | null
  profileWorkspaceName?: string | null
  chatgptPlanType?: string | null
  workspaceAccountId?: string | null
  usesProviderAuth?: boolean
  hasEnvApiKey?: boolean
}

export type CodexAccountMetadata = {
  authKind: 'oauth' | 'api-key' | 'none'
  authSourceLabel: string
  email: string | null
  providerAccountId: string | null
  workspaceLabel: string | null
  workspaceAccountId: string | null
  planType: string | null
  fingerprint: string | null
}

export type ClaudeAccountMetadataInput = {
  emailAddress?: string | null
  organizationUuid?: string | null
  organizationName?: string | null
  planType?: string | null
  authSource?: string | null
}

export type ClaudeAccountMetadata = {
  email: string
  organizationUuid: string | null
  organizationName: string | null
  planType?: string | null
  authSourceLabel: string
  fingerprint: string | null
}

export type CodexIdentityFields = {
  email?: string | null
  providerAccountId?: string | null
  workspaceAccountId?: string | null
}

export type CodexIdentityMatchResult = {
  contradicts: boolean
  matchesManaged: boolean
}

export type ClaudeLoginRef = {
  email: string
  organizationUuid?: string | null
}

export type CcSwitchManagedAccountRef = {
  id: string
  email: string
  normalizedHomePath: string
  managedHomeRuntime?: string | null
  displayName?: string | null
}

export type CodexSystemDefaultRef = {
  hasAuth: boolean
  authKind: string
  email?: string | null
}

export type CcSwitchNativeAccountInput = {
  normalizedHome: string
  normalizedSystemCodexHome: string
  source: CcSwitchNativeAccount['source']
  managedAccounts: CcSwitchManagedAccountRef[]
  systemDefault?: CodexSystemDefaultRef | null
}

export type ManagedSubscriptionAccountInput = {
  id: string
  email: string
  displayName?: string | null
  managedRuntime?: string | null
  providerAccountId?: string | null
  workspaceAccountId?: string | null
  organizationUuid?: string | null
}

export type SubscriptionProvidersInput = {
  app: CcSwitchApp
  activeAccountId?: string | null
  systemDefaultEmail?: string | null
  systemDefaultProviderAccountId?: string | null
  systemDefaultWorkspaceAccountId?: string | null
  systemDefaultOrganizationUuid?: string | null
  accounts: ManagedSubscriptionAccountInput[]
}

export type ProjectedProviderItem = CcSwitchProvider & {
  accountFingerprint?: string | null
}

export type ProviderGroupInput = {
  app: string
  providers: ProjectedProviderItem[]
  nativeAccount?: unknown
}

export type ProviderGroupProjection = {
  app: string
  providers: ProjectedProviderItem[]
  nativeAccount?: unknown
  showNative: boolean
  dedupedCount: number
}

export type AntigravityStoredAccountMetaInput = {
  id: string
  email: string | null
  subject: string | null
  avatarUrl?: string | null
  hasAvatarUrl: boolean
  planType?: string | null
  extractedPlanType?: string | null
  authMethod: string
  createdAt: number
  updatedAt: number
}

export type AntigravityCurrentAccountMetaInput = {
  identityPresent: boolean
  email: string | null
  subject: string | null
  avatarUrl?: string | null
  hasAvatarUrl: boolean
  planType?: string | null
  authMethod: string
}

export type AntigravityAccountStateInput = {
  accounts: AntigravityStoredAccountMetaInput[]
  selectedAccountId: string | null
  activeAccountId: string | null
  current: AntigravityCurrentAccountMetaInput | null
}

export async function normalizeAccountFingerprintViaRust(
  input: AccountFingerprintInput,
  options?: RustQuotaCatalogClientOptions
): Promise<AccountFingerprint> {
  return callRustQuotaCatalog<AccountFingerprint>('normalizeAccountFingerprint', { input }, options)
}

export async function parseCodexAccountMetadataViaRust(
  input: CodexAccountMetadataInput,
  options?: RustQuotaCatalogClientOptions
): Promise<CodexAccountMetadata> {
  return callRustQuotaCatalog<CodexAccountMetadata>('parseCodexAccountMetadata', { input }, options)
}

export async function parseClaudeAccountMetadataViaRust(
  input: ClaudeAccountMetadataInput,
  options?: RustQuotaCatalogClientOptions
): Promise<ClaudeAccountMetadata | null> {
  return callRustQuotaCatalog<ClaudeAccountMetadata | null>(
    'parseClaudeAccountMetadata',
    { input },
    options
  )
}

export async function evaluateCodexIdentityMatchViaRust(
  selected: CodexIdentityFields,
  runtime: CodexIdentityFields,
  options?: RustQuotaCatalogClientOptions
): Promise<CodexIdentityMatchResult> {
  return callRustQuotaCatalog<CodexIdentityMatchResult>(
    'evaluateCodexIdentityMatch',
    { selected, runtime },
    options
  )
}

export async function isSameClaudeLoginViaRust(
  left: ClaudeLoginRef,
  right: ClaudeLoginRef,
  options?: RustQuotaCatalogClientOptions
): Promise<boolean> {
  return callRustQuotaCatalog<boolean>('isSameClaudeLogin', { left, right }, options)
}

export async function projectCcSwitchNativeAccountViaRust(
  input: CcSwitchNativeAccountInput,
  options?: RustQuotaCatalogClientOptions
): Promise<CcSwitchNativeAccount> {
  return callRustQuotaCatalog<CcSwitchNativeAccount>(
    'projectCcSwitchNativeAccount',
    { input },
    options
  )
}

export async function projectSubscriptionProvidersViaRust(
  input: SubscriptionProvidersInput,
  options?: RustQuotaCatalogClientOptions
): Promise<CcSwitchProvider[]> {
  return callRustQuotaCatalog<CcSwitchProvider[]>(
    'projectSubscriptionProviders',
    { input },
    options
  )
}

export async function projectProviderGroupsViaRust(
  groups: ProviderGroupInput[],
  options?: RustQuotaCatalogClientOptions
): Promise<ProviderGroupProjection[]> {
  return callRustQuotaCatalog<ProviderGroupProjection[]>(
    'projectProviderGroups',
    { groups },
    options
  )
}

export type SessionEffectiveRouteInput = {
  agent: string
  route?: {
    app: string
    providerId: string
    model: string
    effort?: string
  } | null
  sessionOptions?: {
    model?: string | null
    effort?: string | null
  } | null
  snapshotModelId?: string | null
  fallbackModelId?: string | null
  providers: {
    id: string
    name: string
    current: boolean
    authentication?: string | null
    subscription?: boolean | null
    defaultModel?: string | null
  }[]
  nativeAccount?: {
    kind: string
    email?: string | null
    displayName?: string | null
    accountId?: string | null
  } | null
  antigravityActiveAccount?: {
    id: string
    email?: string | null
    subject?: string | null
  } | null
}

export async function projectAntigravityAccountStateViaRust(
  input: AntigravityAccountStateInput,
  options?: RustQuotaCatalogClientOptions
): Promise<AntigravityAccountState> {
  return callRustQuotaCatalog<AntigravityAccountState>(
    'projectAntigravityAccountState',
    { input },
    options
  )
}

export async function resolveSessionEffectiveRouteViaRust(
  input: SessionEffectiveRouteInput,
  options?: RustQuotaCatalogClientOptions
): Promise<SessionEffectiveRouteResolution> {
  return callRustQuotaCatalog<SessionEffectiveRouteResolution>(
    'resolveSessionEffectiveRoute',
    { input },
    options
  )
}
