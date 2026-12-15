// Aligns a structured worker's launch options with an optional CC Switch provider/account route.
import type { CcSwitchRoute } from '../../../../../../shared/cc-switch/cc-switch-types'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { ANTIGRAVITY_LEVEL_SUFFIX } from '../../../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'

/** A leveled Antigravity id names its effort, so a saved effort for the seeded model must not override it (#45701). */
export function structuredWorkerModelReplacesSavedSelection(
  agent: TuiAgent,
  model: string | undefined
): boolean {
  return agent === 'antigravity' && model !== undefined && ANTIGRAVITY_LEVEL_SUFFIX.test(model)
}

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
