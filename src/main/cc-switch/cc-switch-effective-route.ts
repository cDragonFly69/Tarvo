import type { ClaudeRateLimitAccountsState } from '../../shared/agent-accounts/managed-account-types'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  isCcSwitchApp,
  type CcSwitchApp,
  type CcSwitchProvider,
  type CcSwitchSelection
} from '../../shared/cc-switch/cc-switch-types'
import {
  projectSubscriptionProvidersViaRust,
  resolveSessionEffectiveRouteViaRust
} from '../rate-limits/rust-account-projection-client'
import type { CcSwitchAccountReaders } from './cc-switch-native-account'
import { listCcSwitchProvidersOffMain } from './cc-switch-route-worker-client'

export type CcSwitchEffectiveRouteDeps = {
  accountService: { listAccounts: CcSwitchAccountReaders['readCodexAccounts'] }
  claudeAccounts: { listAccounts: () => ClaudeRateLimitAccountsState }
}

export async function listCcSwitchAppProviders(
  appName: CcSwitchApp,
  deps: CcSwitchEffectiveRouteDeps
): Promise<CcSwitchProvider[]> {
  const subscriptionPromise =
    appName === 'antigravity'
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
  const providers = isCcSwitchApp(record.provider)
    ? await listCcSwitchAppProviders(record.provider, deps).catch(() => [])
    : []
  const optionModel = typeof record.options?.model === 'string' ? record.options.model : null
  const optionEffort = typeof record.options?.effort === 'string' ? record.options.effort : null
  const effectiveRoute = await resolveSessionEffectiveRouteViaRust({
    agent: record.provider,
    route: selection.route,
    sessionOptions: { model: optionModel, effort: optionEffort },
    providers: providers.map((entry) => ({
      id: entry.id,
      name: entry.name,
      current: entry.current,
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
