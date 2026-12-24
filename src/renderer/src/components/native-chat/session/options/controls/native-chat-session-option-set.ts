import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
import { runSessionOptionSurfaceCall } from './native-chat-session-option-surface-call'
import { ANTIGRAVITY_ACCOUNT_PREFIX } from './use-antigravity-provider-sources'
import { nativeChatModelBrand, providerMatchesBrand } from './native-chat-model-brand'
import { grokCliInstalledNow, resolveGrokLaunchEffort } from './grok-switcher-catalog'

export function setNativeChatSessionOption(args: {
  descriptor: SessionOptionDescriptor
  value: SessionOptionValue
  pendingIds: ReadonlySet<string>
  modelFocus: { notePick: () => void }
  route: CcSwitchRoute | null | undefined
  select: (route: CcSwitchRoute | null) => Promise<unknown>
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
}): void {
  const { descriptor, value, pendingIds, modelFocus, route, select, onSet } = args
  if (pendingIds.has(descriptor.id)) {
    return
  }
  modelFocus.notePick()
  if (
    route &&
    (descriptor.id === 'effort' || descriptor.category === 'thought_level') &&
    typeof value === 'string'
  ) {
    runSessionOptionSurfaceCall(
      null,
      () => {},
      () => {
        const { effort: _previousEffort, ...next } = route
        return select(value === 'default' ? next : { ...next, effort: value })
      }
    )
    return
  }
  if (
    descriptor.valueSource === 'unknown' ||
    descriptor.valueSource === 'default' ||
    (descriptor.fallbackModel ?? descriptor.kind.currentValue) !== value
  ) {
    onSet(descriptor, value)
  }
}

export async function selectNativeChatModelOption(args: {
  value: string
  supplier?: CcSwitchProvider
  sourceOnly?: boolean
  currentModel: string | undefined
  picked: boolean
  route: CcSwitchRoute | null | undefined
  model: SessionOptionDescriptor
  ccSwitch: NativeChatCcSwitchControl
  routeFor: (value: string, supplier: CcSwitchProvider, app: CcSwitchApp) => CcSwitchRoute
  effort?: string
  pendingEffort?: string
  onPickModel: (value: string) => Promise<unknown>
  notePick: () => void
}): Promise<void> {
  const {
    value,
    supplier,
    sourceOnly,
    currentModel,
    picked,
    route,
    model,
    ccSwitch,
    routeFor,
    effort,
    pendingEffort,
    onPickModel,
    notePick
  } = args
  const ccSwitchSupplier =
    supplier?.id.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX) && ccSwitch.app === 'antigravity'
      ? undefined
      : supplier
  if (
    grokCliInstalledNow() &&
    nativeChatModelBrand(value) === 'xai' &&
    ccSwitch.currentClientApp !== 'grok' &&
    !(ccSwitchSupplier && providerMatchesBrand(ccSwitchSupplier, 'xai'))
  ) {
    await ccSwitch.startChat(
      'grok',
      null,
      value,
      undefined,
      resolveGrokLaunchEffort({
        modelId: value,
        sessionEffort: effort,
        pendingEffort,
        fromOtherClient: true
      })
    )
    notePick()
    return
  }
  const sameModel = value === currentModel && ccSwitchSupplier?.id === route?.providerId
  if (!sourceOnly && sameModel && !picked && route && model.settable) {
    await onPickModel(value)
    ccSwitch.refresh()
    notePick()
    return
  }
  const sameEffectiveProvider = Boolean(
    !route &&
    ccSwitchSupplier &&
    ccSwitch.selection?.effectiveRoute?.providerId === ccSwitchSupplier.id
  )
  const sameProvider = Boolean(
    ccSwitchSupplier && route && ccSwitchSupplier.id === route.providerId
  )
  const canPick =
    ccSwitchSupplier || route
      ? ccSwitch.selection?.canChange ||
        (sameProvider && ccSwitch.selection?.canChangeOptions) ||
        (sameEffectiveProvider && model.settable)
      : model.settable
  const explicitPick = !sourceOnly && canPick ? true : undefined
  if (!sameModel || (explicitPick && !picked)) {
    await (ccSwitchSupplier &&
    ccSwitch.app &&
    !(sameEffectiveProvider && !ccSwitch.selection?.canChange)
      ? ccSwitch.select(routeFor(value, ccSwitchSupplier, ccSwitch.app), undefined, explicitPick)
      : route
        ? ccSwitch.select(null, value, explicitPick, effort)
        : onPickModel(value))
  }
  notePick()
}
