import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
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
  const nativeAntigravity = client === 'antigravity' && provider?.authentication !== 'api'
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
  control: NativeChatCcSwitchControl,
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
  const api = window.api.ccSwitch
  const models =
    api && currentModel && !provider.models.some((entry) => entry.id === currentModel)
      ? await api.models({ app, providerId: provider.id })
      : provider.models
  const nextModel = currentModel
    ? models.find((entry) => entry.id === currentModel)
    : (models.find((entry) => entry.configured) ?? models[0])
  if (!nextModel) {
    return false
  }
  await control.select(routeFor(nextModel.id, { ...provider, models }, app))
  return true
}
