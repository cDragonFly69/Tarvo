import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import { ANTIGRAVITY_ACCOUNT_PREFIX } from './antigravity-account-providers'
import type { NativeChatModelBrand } from './native-chat-model-brand'
import { isProviderApiAuth } from './provider-auth-mode'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

export type CrossClientApiSource = {
  app: CcSwitchApp
  provider: CcSwitchProvider
}

export type ModelSourceBrowseTarget = {
  app: ModelRouteClientApp
  providerId?: string
  brand?: NativeChatModelBrand
}

export type CompatibleModelSourceSwitch = CrossClientApiSource & {
  fallbackBrowse: ModelSourceBrowseTarget
}

export type ModelSourceCatalogs = {
  dshProviders?: readonly CcSwitchProvider[]
  currentClient: ModelRouteClientApp | undefined
  controlApp: ModelRouteClientApp | undefined
  controlProviders: readonly CcSwitchProvider[]
  alternateProviders: readonly CcSwitchProvider[]
  codexProviders: readonly CcSwitchProvider[]
  needsCodexCatalog: boolean
  antigravityProviders: readonly CcSwitchProvider[]
  nativeAntigravityProviders: readonly CcSwitchProvider[]
}

function isBridgeClient(
  client: ModelRouteClientApp | undefined
): client is 'claude' | 'codex' | 'antigravity' {
  return client === 'claude' || client === 'codex' || client === 'antigravity'
}

/** API providers are shared across bridge clients; account logins and official providers stay on their own CLI. */
export function resolveCrossClientApiSource(input: {
  currentClient: ModelRouteClientApp | undefined
  targetApp: ModelRouteClientApp
  provider: CcSwitchProvider | undefined
  currentClientProviders: readonly CcSwitchProvider[]
  canChange: boolean | undefined
}): CrossClientApiSource | undefined {
  const { currentClient, targetApp, provider, currentClientProviders, canChange } = input
  if (!canChange || !provider || provider.unavailableReason) {
    return undefined
  }
  if (!isBridgeClient(currentClient) || targetApp === currentClient) {
    return undefined
  }
  if (targetApp !== 'claude' && targetApp !== 'codex' && targetApp !== 'antigravity') {
    return undefined
  }
  if (!isProviderApiAuth(provider)) {
    return undefined
  }
  const shared = currentClientProviders.find((entry) => entry.id === provider.id)
  if (!shared || !isProviderApiAuth(shared)) {
    return undefined
  }
  return { app: currentClient, provider: shared }
}

export function providersForApp(
  catalogs: ModelSourceCatalogs,
  app: ModelRouteClientApp
): readonly CcSwitchProvider[] {
  if (app === 'antigravity') {
    return catalogs.antigravityProviders
  }
  if (app === 'dsh') {
    return catalogs.dshProviders ?? []
  }
  if (app === 'grok') {
    return []
  }
  if (app === catalogs.currentClient || app === catalogs.controlApp) {
    return catalogs.controlProviders
  }
  if (app === 'codex') {
    return catalogs.needsCodexCatalog ? catalogs.codexProviders : catalogs.alternateProviders
  }
  return catalogs.alternateProviders
}

export function resolveModelSourceSwitch(input: {
  target: ModelSourceBrowseTarget
  catalogs: ModelSourceCatalogs
  canChange: boolean | undefined
  canSwitchDraft?: boolean
}): CompatibleModelSourceSwitch | undefined {
  const { target, catalogs, canChange, canSwitchDraft } = input
  const { currentClient, controlProviders, nativeAntigravityProviders } = catalogs
  if (canSwitchDraft && target.app !== currentClient) {
    return undefined
  }
  const gateway =
    target.app === 'antigravity' &&
    (currentClient === 'claude' || currentClient === 'codex') &&
    target.providerId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX)
  if (gateway) {
    const provider = nativeAntigravityProviders.find((entry) => entry.id === target.providerId)
    return provider && currentClient
      ? {
          app: currentClient,
          provider,
          fallbackBrowse: {
            ...target,
            app: currentClient,
            brand: currentClient === 'claude' ? 'anthropic' : 'google'
          }
        }
      : undefined
  }
  if (isBridgeClient(currentClient) && target.app === currentClient) {
    const provider = controlProviders.find((entry) => entry.id === target.providerId)
    return provider ? { app: currentClient, provider, fallbackBrowse: target } : undefined
  }
  const crossClient = resolveCrossClientApiSource({
    currentClient,
    targetApp: target.app,
    provider: providersForApp(catalogs, target.app).find((entry) => entry.id === target.providerId),
    currentClientProviders: controlProviders,
    canChange
  })
  return crossClient
    ? { ...crossClient, fallbackBrowse: { ...target, app: crossClient.app } }
    : undefined
}
