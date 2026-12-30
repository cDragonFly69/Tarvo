import { useEffect, useRef } from 'react'
import type { NativeChatSourceBrowse } from './NativeChatModelSources'
import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
import { clientModelBrand, nativeChatModelBrand } from './native-chat-model-brand'
import {
  parseDshModelId,
  sameDshModelId
} from '../../../../../../../shared/agent-session/options/dsh-model-id'
import { isOfficialOrSubscriptionProvider } from './provider-source-categories'
import { isProviderApiAuth } from './provider-auth-mode'
import { providerModelCatalog } from '@/hooks/provider-model-catalog-store'
import { resolveModelSourceSwitch, type ModelSourceCatalogs } from './cross-client-api-source'
import {
  ANTIGRAVITY_ACCOUNT_PREFIX,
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
    provider && client !== 'grok' && !nativeAntigravity
      ? routeFor(model, provider, client, effort)
      : null,
    model,
    nativeAntigravity
      ? antigravityAccountIdFromProviderId(provider?.id ?? accountProviderId)
      : undefined,
    effort
  )
}

export function useModelSourceSelection(
  open: boolean,
  control: NativeChatCcSwitchControl,
  currentModel: string | undefined,
  setBrowse: (target: NativeChatSourceBrowse | null) => void
) {
  const revision = useRef(0)
  const client = control.currentClientApp ?? control.app
  const cancelSelection = () => {
    revision.current++
  }
  useEffect(() => cancelSelection, [open, client])
  function selectCompatible(
    target: NativeChatSourceBrowse,
    routeFor: ModelRouteBuilder,
    accounts: CcSwitchProvider[],
    catalogs?: ModelSourceCatalogs
  ) {
    if (!client || client === 'grok') {
      return
    }
    if (client === 'dsh') {
      if (target.app !== 'dsh') {
        return
      }
      if (!target.providerId) {
        if (!control.selection?.canChange) {
          return
        }
        const started = revision.current
        const ownsCurrentModel = Boolean(
          control.selection?.route ||
          (currentModel &&
            control.providers.some((entry) =>
              entry.models.some((model) => sameDshModelId(model.id, currentModel))
            ))
        )
        const nativeModel = ownsCurrentModel ? undefined : currentModel
        return control.select(null, nativeModel).then(() => {
          if (revision.current !== started) {
            return false
          }
          setBrowse(null)
          return true
        })
      }
      const found = control.providers.find((entry) => entry.id === target.providerId)
      if (!found) {
        return
      }
      const started = revision.current
      const current = () => revision.current === started
      setBrowse(target)
      return switchCompatibleModelSource(
        control,
        'dsh',
        found,
        currentModel,
        routeFor,
        current
      ).then((switched) => {
        if (!current()) {
          return false
        }
        setBrowse(switched ? null : target)
        return switched
      })
    }
    let app: CcSwitchApp
    let provider: CcSwitchProvider
    let fallbackBrowse: NativeChatSourceBrowse = target
    if (catalogs) {
      const sourceSwitch = resolveModelSourceSwitch({
        target,
        catalogs,
        canChange: control.selection?.canChange,
        canSwitchDraft: Boolean(control.canSwitchDraft)
      })
      if (!sourceSwitch) {
        return
      }
      app = sourceSwitch.app
      provider = sourceSwitch.provider
      fallbackBrowse = sourceSwitch.fallbackBrowse
    } else {
      if (control.canSwitchDraft && target.app !== client) {
        return
      }
      const gateway =
        target.app === 'antigravity' &&
        client !== 'antigravity' &&
        target.providerId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX)
      const pool = gateway ? accounts : target.app === client ? control.providers : []
      const found = pool.find((entry) => entry.id === target.providerId)
      if (!found) {
        return
      }
      provider = found
      app = gateway ? (client as CcSwitchApp) : (target.app as CcSwitchApp)
      fallbackBrowse = gateway
        ? { ...target, app: client, brand: client === 'claude' ? 'anthropic' : 'google' }
        : target
    }
    const started = revision.current
    const current = () => revision.current === started
    if (isProviderApiAuth(provider)) {
      setBrowse(target)
    }
    return switchCompatibleModelSource(
      control,
      app,
      provider,
      currentModel,
      routeFor,
      current
    ).then((switched) => {
      if (!current()) {
        return false
      }
      setBrowse(switched ? null : fallbackBrowse)
      return switched
    })
  }
  return { selectCompatible, cancelSelection }
}

export async function continueModelSourceSelection(input: {
  target: NativeChatSourceBrowse
  currentClient: ModelRouteClientApp | undefined
  canChange: boolean | undefined
  currentModel: string | undefined
  select: NativeChatCcSwitchControl['select']
  setBrowse: (target: NativeChatSourceBrowse | null) => void
  selectAntigravityAccount: (providerId?: string) => Promise<void>
  followSelectedAccount?: () => Promise<void>
  onRelist?: () => void
  route?: { model: string; effort?: string }
}): Promise<boolean> {
  const { target, currentClient } = input
  if (target.app === 'antigravity') {
    if (currentClient === 'antigravity') {
      if (input.route) {
        if (!input.canChange) {
          return false
        }
        await input.select(null, input.route.model, undefined, input.route.effort)
      }
      input.setBrowse(null)
      await input.selectAntigravityAccount(target.providerId)
      await input.followSelectedAccount?.()
      input.onRelist?.()
      return true
    }
    input.setBrowse({ ...target, brand: 'google' })
    return false
  }
  if (target.app === 'dsh' || target.app === 'grok') {
    if (currentClient === target.app) {
      if (!target.providerId && target.app === 'dsh' && input.canChange) {
        await input.select(null, input.route ? undefined : input.currentModel)
      }
      input.setBrowse(null)
      return true
    }
    input.setBrowse({ ...target, brand: target.app === 'grok' ? 'xai' : 'deepseek' })
    return false
  }
  if (target.app === currentClient && !target.providerId && input.canChange) {
    await input.select(null, input.currentModel)
    input.setBrowse(null)
    return true
  }
  input.setBrowse(target)
  return false
}

export async function switchCompatibleModelSource(
  control: Pick<NativeChatCcSwitchControl, 'selection' | 'select'>,
  app: CcSwitchApp,
  provider: CcSwitchProvider,
  currentModel: string | undefined,
  routeFor: ModelRouteBuilder,
  current: () => boolean = () => true
): Promise<boolean> {
  if (!control.selection?.canChange || provider.unavailableReason) {
    return false
  }
  if (provider.id === control.selection.route?.providerId) {
    return true
  }
  const catalog =
    isProviderApiAuth(provider) && window.api?.ccSwitch
      ? providerModelCatalog(window.api.ccSwitch, app, provider)
      : undefined
  const models = provider.models.length ? provider.models : (catalog?.snapshot().models ?? [])
  const configured = models.find((entry) => entry.configured)
  if (app === 'dsh') {
    const bareCurrent = currentModel ? (parseDshModelId(currentModel)?.model ?? currentModel) : null
    const matched =
      (currentModel ? models.find((entry) => sameDshModelId(entry.id, currentModel)) : undefined) ??
      (bareCurrent
        ? models.find((entry) => (parseDshModelId(entry.id)?.model ?? entry.id) === bareCurrent)
        : undefined) ??
      configured ??
      models[0]
    if (!matched) {
      return false
    }
    const target = models === provider.models ? provider : { ...provider, models }
    await control.select(routeFor(matched.id, target, app, control.selection.route?.effort))
    return true
  }
  if (!currentModel) {
    const initial = configured ?? models[0]
    if (!initial) {
      return false
    }
    await control.select(routeFor(initial.id, { ...provider, models }, app))
    return true
  }
  const official = isOfficialOrSubscriptionProvider(provider)
  // Official entries can contain only launch presets. They never expose an API-key catalog.
  const retainNative =
    official && !configured && nativeChatModelBrand(currentModel) === clientModelBrand(app)
  let target = models === provider.models ? provider : { ...provider, models }
  if (!retainNative && !models.some((entry) => entry.id === currentModel)) {
    if (official || !catalog) {
      return false
    }
    if (!catalog.snapshot().models.length) {
      await catalog.ensure()
    }
    const discovered = catalog.snapshot().models
    if (!current() || !discovered.some((entry) => entry.id === currentModel)) {
      return false
    }
    target = { ...provider, models: discovered }
  }
  await control.select(routeFor(currentModel, target, app, control.selection.route?.effort))
  return true
}
