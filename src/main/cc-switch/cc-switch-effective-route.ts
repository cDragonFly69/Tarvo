import type { ClaudeRateLimitAccountsState } from '../../shared/agent-accounts/managed-account-types'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  isCcSwitchApp,
  type CcSwitchApp,
  type CcSwitchProvider,
  type CcSwitchSelection,
  type SessionEffectiveRouteResolution
} from '../../shared/cc-switch/cc-switch-types'
import {
  projectSubscriptionProvidersViaRust,
  resolveSessionEffectiveRouteViaRust
} from '../rate-limits/rust-account-projection-client'
import {
  accountSource,
  type CcSwitchAccountReaders,
  type RouteSettings
} from './cc-switch-native-account'
import { listCcSwitchProvidersOffMain } from './cc-switch-route-worker-client'
import { readNativeCliRoute } from './native-cli-route'
import { agentSessionAccountHomePath } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'

export type CcSwitchEffectiveRouteDeps = {
  settings?: RouteSettings
  accountService: { listAccounts: CcSwitchAccountReaders['readCodexAccounts'] }
  claudeAccounts: { listAccounts: () => ClaudeRateLimitAccountsState }
}

export async function listCcSwitchAppProviders(
  appName: CcSwitchApp,
  deps: CcSwitchEffectiveRouteDeps
): Promise<CcSwitchProvider[]> {
  const subscriptionPromise =
    appName === 'antigravity' || appName === 'dsh'
      ? Promise.resolve<CcSwitchProvider[]>([])
      : (async () => {
          const state =
            appName === 'codex'
              ? await deps.accountService.listAccounts()
              : deps.claudeAccounts.listAccounts()
          const systemDefaultEmail =
            'systemDefault' in state
              ? (state.systemDefault?.email ?? null)
              : 'systemDefaultEmail' in state
                ? (state.systemDefaultEmail ?? null)
                : null
          return projectSubscriptionProvidersViaRust({
            app: appName,
            activeAccountId: state.activeAccountId,
            systemDefaultEmail,
            accounts: state.accounts.map((account) => ({
              id: account.id,
              email: account.email,
              displayName: account.displayName ?? null,
              managedRuntime:
                'managedHomeRuntime' in account
                  ? (account.managedHomeRuntime ?? null)
                  : 'managedAuthRuntime' in account
                    ? (account.managedAuthRuntime ?? null)
                    : null
            }))
          })
        })()
  const [subs, apiProviders] = await Promise.allSettled([
    subscriptionPromise,
    listCcSwitchProvidersOffMain(appName)
  ])
  return [
    ...(subs.status === 'fulfilled' ? subs.value : []),
    ...(apiProviders.status === 'fulfilled' ? apiProviders.value : [])
  ]
}

export async function attachSessionEffectiveRoute(
  record: AgentSessionRecord,
  selection: CcSwitchSelection,
  deps: CcSwitchEffectiveRouteDeps
): Promise<CcSwitchSelection> {
  if (!isNativeLocalLocation(record.location) || !isCcSwitchApp(record.provider)) {
    return selection
  }
  const providers = await listCcSwitchAppProviders(record.provider, deps)
  const optionModel = typeof record.options?.model === 'string' ? record.options.model : null
  const optionEffort = typeof record.options?.effort === 'string' ? record.options.effort : null
  let native: SessionEffectiveRouteResolution | undefined
  if (!selection.route) {
    try {
      native = await readNativeCliRoute(
        record,
        providers,
        deps.settings?.agentDefaultEnv?.[record.provider]
      )
    } catch {
      native = undefined
    }
  }
  if (native) {
    return {
      ...selection,
      nativeAccount: { kind: 'api-key', source: selection.nativeAccount?.source ?? 'running' },
      effectiveRoute: native,
      ...(native.effort ? { defaultEffort: native.effort } : {})
    }
  }
  const home = agentSessionAccountHomePath(
    record.launchedAccount?.accountHome ?? record.accountHome
  )
  const account =
    !selection.route &&
    record.provider !== 'antigravity' &&
    record.provider !== 'dsh' &&
    deps.settings
      ? accountSource(record.provider, home, deps.settings)
      : undefined
  const effectiveRoute = await resolveSessionEffectiveRouteViaRust({
    agent: record.provider,
    route: selection.route,
    sessionOptions: { model: optionModel, effort: optionEffort },
    providers: providers
      .filter((entry) => selection.route || entry.id === account?.providerId)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        current: entry.id === account?.providerId,
        authentication: entry.authentication ?? null,
        subscription: entry.subscription ?? null
      })),
    nativeAccount: selection.nativeAccount
      ? {
          kind: selection.nativeAccount.kind,
          accountId: selection.nativeAccount.accountId,
          email: selection.nativeAccount.email ?? null,
          displayName: selection.nativeAccount.displayName ?? null
        }
      : null
  })
  const authentication = record.ccSwitch
    ? (record.ccSwitch.source ?? 'api')
    : providers.find((provider) => provider.id === effectiveRoute.providerId)?.authentication
  return { ...selection, effectiveRoute: { ...effectiveRoute, authentication } }
}
