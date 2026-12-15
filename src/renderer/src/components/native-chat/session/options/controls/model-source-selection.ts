import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
import { clientModelBrand, nativeChatModelBrand } from './native-chat-model-brand'
import { isOfficialOrSubscriptionProvider } from './provider-source-categories'
import { isProviderApiAuth } from './provider-auth-mode'
import {
  antigravityAccountIdFromProviderId,
  type ModelRouteClientApp
} from './use-antigravity-provider-sources'

export type ModelRouteBuilder = (
  model: string,
  provider: CcSwitchProvider,
  app: CcSwitchApp,
  effort?: string
) => CcSwitchRoute

export function launchBrowsedModel(
  control: NativeChatCcSwitchControl,
  client: ModelRouteClientApp,
  model: string,
  provider: CcSwitchProvider | undefined,
  accountProviderId: string | undefined,
  routeFor: ModelRouteBuilder,
  effort?: string
): Promise<void> {
  const nativeAntigravity = client === 'antigravity' && !isProviderApiAuth(provider)
  return control.startChat(
    client,
    provider && client !== 'dsh' && !nativeAntigravity
      ? routeFor(model, provider, client, effort)
      : null,
    model,
    nativeAntigravity
      ? antigravityAccountIdFromProviderId(provider?.id ?? accountProviderId)
      : undefined,
    effort
  )
}

export async function switchCompatibleModelSource(
  control: Pick<NativeChatCcSwitchControl, 'selection' | 'select'>,
  app: CcSwitchApp,
  provider: CcSwitchProvider,
  currentModel: string | undefined,
  routeFor: ModelRouteBuilder
): Promise<boolean> {
  if (!control.selection?.canChange || provider.unavailableReason) {
    return false
  }
  if (provider.id === control.selection.route?.providerId) {
    return true
  }
  const { models } = provider
  const configured = models.find((entry) => entry.configured)
  if (!currentModel) {
    const initial = configured ?? models[0]
    if (!initial) {
      return false
    }
    await control.select(routeFor(initial.id, provider, app))
    return true
  }
  const official = isOfficialOrSubscriptionProvider(provider)
  // Official entries can contain only launch presets. They never expose an API-key catalog.
  const retainNative =
    official && !configured && nativeChatModelBrand(currentModel) === clientModelBrand(app)
  let target = provider
  if (!retainNative && !models.some((entry) => entry.id === currentModel)) {
    if (official || !isProviderApiAuth(provider) || !window.api?.ccSwitch) {
      return false
    }
    const discovered = await window.api.ccSwitch.models({ app, providerId: provider.id })
    if (!discovered.some((entry) => entry.id === currentModel)) {
      return false
    }
    target = { ...provider, models: discovered }
  }
  await control.select(routeFor(currentModel, target, app, control.selection.route?.effort))
  return true
}
