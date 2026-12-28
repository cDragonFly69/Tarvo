import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
export type CcSwitchApp = 'claude' | 'codex' | 'antigravity' | 'dsh'
import { antigravityGatewayAccountId, subscriptionAccountId } from './cc-switch-subscriptions'

export type CcSwitchModel = {
  id: string
  label: string
  reasoningLevels: string[]
  /** An explicit empty list from the source, rather than missing capability metadata. */
  reasoningUnavailable?: true
  /** A level list explicitly configured for this model in the provider's model catalog. */
  reasoningConfigured?: true
  /** Explicitly configured in CC Switch, including a mapping to an otherwise built-in model. */
  configured?: true
  catalogSource?: {
    kind: 'official-public'
    url: string
    fetchedAt: number
  }
}

export const PROVIDER_CATALOG_TTL_MS = 5 * 60_000

export type ProviderModelSnapshot = {
  models: CcSwitchModel[]
  checkedAt: number
}

export type CcSwitchProvider = {
  id: string
  catalogRevision?: string
  catalogSnapshot?: ProviderModelSnapshot
  name: string
  avatarUrl?: string | null
  planType?: string | null
  current: boolean
  authentication?: 'api' | 'official'
  endpointFingerprint?: string
  subscription?: true
  models: CcSwitchModel[]
  unavailableReason?: string
  builtinWebSearchUnavailable?: true
}

export type CcSwitchRoute = {
  app: CcSwitchApp
  providerId: string
  model: string
  effort?: string
}

export type CcSwitchRouteBinding = {
  route: CcSwitchRoute
  endpointIdentity: string
  source?: 'official'
}

export type SessionEffectiveRouteResolution = {
  modelId?: string
  effort?: string
  providerId?: string
  providerLabel?: string
  authentication?: CcSwitchProvider['authentication']
  accountId?: string
  source: string
}

export type CcSwitchSelection = {
  route: CcSwitchRoute | null
  modelPicked?: true
  canChange: boolean
  /** Model and reasoning level on the bound source can update while work is active. */
  canChangeOptions?: boolean
  /** True when this local chat is still an unsent blank draft that can switch CLIs in place. */
  canSwitchDraft?: boolean
  reason?: string
  reasonCode?: 'busy'
  /** Identity for the same account home used by this chat's model catalog; no credentials. */
  nativeAccount?: CcSwitchNativeAccount
  /** Client config's reasoning effort (e.g. Codex config.toml) when no chat effort is picked. */
  defaultEffort?: string
  /** Authoritative session effective model/provider route resolved by Rust (`tavro-usage`). */
  effectiveRoute?: SessionEffectiveRouteResolution
}

export type CcSwitchNativeAccount = {
  kind: 'account' | 'api-key' | 'signed-out' | 'unknown'
  accountId?: string
  email?: string
  displayName?: string
  source: 'running' | 'next-turn'
}

export type DraftChatChoice = {
  sessionId: string
  agent: TuiAgent
  route: CcSwitchRoute | null
  model?: string
  effort?: string
}

export type CcSwitchApi = {
  switchDraft(input: DraftChatChoice): Promise<boolean>
  list(app: CcSwitchApp): Promise<CcSwitchProvider[]>
  models(input: CcSwitchModelCatalogRequest): Promise<CcSwitchModel[]>
  officialModels(input: CcSwitchOfficialModelCatalogRequest): Promise<CcSwitchOfficialCatalog>
  accounts(app: CcSwitchApp): Promise<CcSwitchProvider[]>
  selection(sessionId: string): Promise<CcSwitchSelection>
  select(input: {
    sessionId: string
    route: CcSwitchRoute | null
    nativeModel?: string
    nativeEffort?: string
    modelPicked?: true
  }): Promise<CcSwitchSelection>
}

export type CcSwitchModelCatalogRequest = {
  app: CcSwitchApp
  providerId: string
  catalogRevision?: string
  refresh?: boolean
}

export type CcSwitchOfficialModelCatalogRequest = {
  app: CcSwitchApp
  brand?: string
  refresh?: boolean
  cachedOnly?: boolean
}

export type CcSwitchCatalogError = 'unavailable' | 'network' | 'invalid' | 'storage'

export type CcSwitchOfficialCatalog = {
  models: CcSwitchModel[]
  error: CcSwitchCatalogError | null
  nextCheckAt: number
}

export function isCcSwitchApp(value: unknown): value is CcSwitchApp {
  return value === 'claude' || value === 'codex' || value === 'antigravity' || value === 'dsh'
}

export function isCcSwitchProviderId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (/^ccs-[a-f0-9]{64}$/.test(value) ||
      subscriptionAccountId(value) !== undefined ||
      antigravityGatewayAccountId(value) !== undefined)
  )
}

export function isCcSwitchModelCatalogRequest(
  input: unknown
): input is CcSwitchModelCatalogRequest {
  return (
    !!input &&
    typeof input === 'object' &&
    'app' in input &&
    isCcSwitchApp(input.app) &&
    'providerId' in input &&
    isCcSwitchProviderId(input.providerId) &&
    input.providerId.startsWith('ccs-') &&
    (!('catalogRevision' in input) ||
      (typeof input.catalogRevision === 'string' &&
        /^[a-f0-9]{64}$/.test(input.catalogRevision))) &&
    (!('refresh' in input) || typeof input.refresh === 'boolean') &&
    Object.keys(input).every((key) =>
      ['app', 'providerId', 'catalogRevision', 'refresh'].includes(key)
    )
  )
}

export function isCcSwitchModelId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 512 &&
    value.trim() === value &&
    !value.includes('://') &&
    !/\p{Cc}/u.test(value)
  )
}

export function isCcSwitchEffort(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_-]{1,32}$/i.test(value) && value !== 'default'
}

export function isCcSwitchRoute(value: unknown): value is CcSwitchRoute {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  return (
    'app' in value &&
    isCcSwitchApp(value.app) &&
    'providerId' in value &&
    isCcSwitchProviderId(value.providerId) &&
    'model' in value &&
    isCcSwitchModelId(value.model) &&
    (!('effort' in value) || value.effort === undefined || isCcSwitchEffort(value.effort)) &&
    Object.keys(value).every((key) => ['app', 'providerId', 'model', 'effort'].includes(key))
  )
}

export function isCcSwitchRouteBinding(
  value: unknown,
  provider?: string
): value is CcSwitchRouteBinding {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  return (
    'route' in value &&
    isCcSwitchRoute(value.route) &&
    (provider === undefined || value.route.app === provider) &&
    'endpointIdentity' in value &&
    typeof value.endpointIdentity === 'string' &&
    /^[a-f0-9]{64}$/.test(value.endpointIdentity) &&
    (!('source' in value) || value.source === 'official') &&
    Object.keys(value).every((key) => ['route', 'endpointIdentity', 'source'].includes(key))
  )
}

export function isCcSwitchSessionRoute(
  binding: unknown,
  reset: unknown,
  provider: string
): boolean {
  return (
    (binding === undefined || isCcSwitchRouteBinding(binding, provider)) &&
    (reset === undefined || (reset === true && binding === undefined))
  )
}
