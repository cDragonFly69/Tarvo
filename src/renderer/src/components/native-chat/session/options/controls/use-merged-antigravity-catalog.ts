import { useMemo } from 'react'
import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { useAntigravityProviderSources } from './use-antigravity-provider-sources'

type AntigravityCatalog = ReturnType<typeof useAntigravityProviderSources>
type CcCatalog = {
  providers: readonly CcSwitchProvider[]
  error: string | null
  refresh: () => void
}

export function useMergedAntigravityCatalog(input: {
  controlApp: CcSwitchApp | undefined
  controlProviders: readonly CcSwitchProvider[]
  antigravityCatalog: AntigravityCatalog
  agyCcCatalog: CcCatalog
  needsAntigravityCcSwitchCatalog: boolean
}) {
  const agyCcsProviders =
    input.controlApp === 'antigravity' ? input.controlProviders : input.agyCcCatalog.providers
  const mergedAntigravityProviders = useMemo(
    () => [...input.antigravityCatalog.providers, ...agyCcsProviders],
    [input.antigravityCatalog.providers, agyCcsProviders]
  )
  const mergedAntigravityCatalog = useMemo(
    () => ({
      ...input.antigravityCatalog,
      providers: mergedAntigravityProviders,
      error: input.antigravityCatalog.error ?? input.agyCcCatalog.error,
      refresh: (forceModels = true) => {
        input.antigravityCatalog.refresh(forceModels)
        if (input.needsAntigravityCcSwitchCatalog) {
          input.agyCcCatalog.refresh()
        }
      }
    }),
    [
      input.antigravityCatalog,
      input.agyCcCatalog,
      mergedAntigravityProviders,
      input.needsAntigravityCcSwitchCatalog
    ]
  )
  return { agyCcsProviders, mergedAntigravityProviders, mergedAntigravityCatalog }
}
