// Aligns a structured worker's launch options with an optional CC Switch provider/account route.
import type { CcSwitchRoute } from '../../../../../../shared/cc-switch/cc-switch-types'

export type StructuredWorkerRouteLaunch = {
  options?: Readonly<Record<string, string>>
  optionsMode?: 'replace-model-selection'
  ccSwitchRoute?: CcSwitchRoute
}

export function resolveStructuredWorkerRouteLaunch(args: {
  options: Readonly<Record<string, string>> | undefined
  ccSwitchRoute: CcSwitchRoute | undefined
  replacesSavedSelection: boolean
}): StructuredWorkerRouteLaunch {
  const { options, ccSwitchRoute: route, replacesSavedSelection } = args
  const routeOptions = route
    ? Object.assign(
        {},
        options,
        { model: route.model },
        route.effort ? { effort: route.effort } : {}
      )
    : undefined
  if (routeOptions && !route?.effort) {
    delete routeOptions.effort
  }
  const launchOptions = routeOptions ?? options
  return {
    ...(launchOptions ? { options: launchOptions } : {}),
    ...(route
      ? { ccSwitchRoute: route, optionsMode: 'replace-model-selection' as const }
      : replacesSavedSelection
        ? { optionsMode: 'replace-model-selection' as const }
        : {})
  }
}
