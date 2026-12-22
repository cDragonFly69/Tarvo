import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import type { CcSwitchSelection } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

export function canOpenNativeChatModelPopover(
  selection: CcSwitchSelection | null,
  model: { id: string; settable: boolean; transport: string },
  shownOptionsCount: number,
  canBrowseSources: boolean,
  pendingIds: ReadonlySet<string>,
  isWorking?: boolean
): boolean {
  return (
    Boolean(selection?.route || selection?.canChange || shownOptionsCount || canBrowseSources) ||
    (model.settable &&
      !pendingIds.has(model.id) &&
      (!isWorking || model.transport === 'agent-session'))
  )
}

export function resolveNativeChatPopoverReadOnly(
  selection: CcSwitchSelection | null,
  currentSessionProviderId: string | undefined,
  modelSettable: boolean,
  editingCurrentSource: boolean,
  providerUnavailableReason: string | undefined,
  routeReason: string | null,
  modelReason: string | null
): { canChangeCurrentOptions: boolean; footerReadOnlyReason: string | null } {
  const route = selection?.route
  const canChangeCurrentOptions = Boolean(
    route
      ? selection?.canChange || selection?.canChangeOptions
      : currentSessionProviderId && modelSettable
  )
  const footerReadOnlyReason = !editingCurrentSource
    ? null
    : (providerUnavailableReason ??
      (canChangeCurrentOptions ? null : route ? routeReason : modelReason))
  return { canChangeCurrentOptions, footerReadOnlyReason }
}

export function useNativeChatModelSourceControls(
  control: { available: boolean; selection: CcSwitchSelection | null },
  client: ModelRouteClientApp | undefined,
  onClose: () => void
) {
  const t = useTranslate()
  const { selection } = control
  const openSettingsTarget = useAppStore((state) => state.openSettingsTarget)
  const openSettingsPage = useAppStore((state) => state.openSettingsPage)
  return {
    canOpenModel: canOpenNativeChatModelPopover,
    readOnlyState: resolveNativeChatPopoverReadOnly,
    routeReason:
      selection?.reasonCode === 'busy'
        ? t(
            'modelRoute.busySource',
            'Finish or stop the current work and queued messages before changing the API provider.'
          )
        : (selection?.reason ?? null),
    manageAccount:
      control.available && client
        ? (accountClient: ModelRouteClientApp = client) => {
            onClose()
            openSettingsTarget({
              pane: 'accounts',
              repoId: null,
              sectionId: `accounts-${accountClient}`,
              hostScope: { kind: 'local' },
              intent: 'native-accounts'
            })
            openSettingsPage()
          }
        : undefined
  }
}
