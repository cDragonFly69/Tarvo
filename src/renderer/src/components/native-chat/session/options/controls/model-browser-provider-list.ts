import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

const NO_BROWSER_PROVIDERS: readonly CcSwitchProvider[] = []

export function listedModelBrowserProviders(input: {
  selectedClient: ModelRouteClientApp | undefined
  dshProviders: readonly CcSwitchProvider[]
  mergedAntigravityProviders: readonly CcSwitchProvider[]
  needsCodexCatalog: boolean
  codexProviders: readonly CcSwitchProvider[]
  controlApp: CcSwitchApp | undefined
  controlProviders: readonly CcSwitchProvider[]
  alternateProviders: readonly CcSwitchProvider[]
  antigravityProviders: readonly CcSwitchProvider[]
}): readonly CcSwitchProvider[] {
  if (input.selectedClient === 'dsh') {
    return input.dshProviders
  }
  const baseProviders =
    input.selectedClient === 'antigravity'
      ? input.mergedAntigravityProviders
      : input.selectedClient === 'grok'
        ? NO_BROWSER_PROVIDERS
        : input.selectedClient === 'codex' && input.needsCodexCatalog
          ? input.codexProviders
          : input.selectedClient === input.controlApp
            ? input.controlProviders
            : input.alternateProviders
  return input.selectedClient === 'claude' || input.selectedClient === 'codex'
    ? [...baseProviders, ...input.antigravityProviders]
    : baseProviders
}
