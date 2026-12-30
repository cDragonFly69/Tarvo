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
import { buildSubscriptionProvidersInput } from './cc-switch-subscription-input'
import {
  accountSource,
  type CcSwitchAccountReaders,
  type RouteSettings
} from './cc-switch-native-account'
import { listCcSwitchProvidersOffMain } from './cc-switch-route-worker-client'
import { readNativeCliRoute } from './native-cli-route'
import {
  agentSessionAccountHomePath,
  type AgentSessionAccountHome
} from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  antigravityAccountProviderId,
  subscriptionAccountId
} from '../../shared/cc-switch/cc-switch-subscriptions'
import { antigravityAccountIdForHome } from '../antigravity/antigravity-account-home'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'

export function resolveFoldedAccountProviderId(
  providerId: string | undefined,
  providers: readonly Pick<CcSwitchProvider, 'id' | 'current' | 'subscription'>[]
): string | undefined {
  if (providerId !== 'account:system') {
    return providerId
  }
  if (providers.some((entry) => entry.id === 'account:system')) {
    return providerId
  }
  const folded = providers.find(
    (entry) => entry.current && (entry.subscription === true || entry.id.startsWith('account:'))
  )
  return folded?.id ?? providerId
}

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
          return projectSubscriptionProvidersViaRust(
            buildSubscriptionProvidersInput(appName, state)
          )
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
  deps: CcSwitchEffectiveRouteDeps,
  /** Where the chat starts next, when it can differ from its last launch. */
  nextAccountHome: AgentSessionAccountHome | null = null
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
  const accountHome = nextAccountHome ?? record.launchedAccount?.accountHome ?? record.accountHome
  const home = agentSessionAccountHomePath(accountHome)
  const account =
    !selection.route &&
    record.provider !== 'antigravity' &&
    record.provider !== 'dsh' &&
    deps.settings
      ? accountSource(record.provider, home, deps.settings)
      : undefined
  const resolvedAccountProviderId = resolveFoldedAccountProviderId(account?.providerId, providers)
  const resolvedNativeAccount =
    selection.nativeAccount?.kind === 'account' &&
    selection.nativeAccount.accountId === 'system' &&
    resolvedAccountProviderId &&
    resolvedAccountProviderId !== 'account:system'
      ? {
          ...selection.nativeAccount,
          accountId:
            subscriptionAccountId(resolvedAccountProviderId) ?? selection.nativeAccount.accountId
        }
      : selection.nativeAccount
  const effectiveRoute = await resolveSessionEffectiveRouteViaRust({
    agent: record.provider,
    route: selection.route,
    sessionOptions: { model: optionModel, effort: optionEffort },
    providers: providers
      .filter((entry) => selection.route || entry.id === resolvedAccountProviderId)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        current: entry.id === resolvedAccountProviderId,
        authentication: entry.authentication ?? null,
        subscription: entry.subscription ?? null
      })),
    nativeAccount: resolvedNativeAccount
      ? {
          kind: resolvedNativeAccount.kind,
          accountId: resolvedNativeAccount.accountId,
          email: resolvedNativeAccount.email ?? null,
          displayName: resolvedNativeAccount.displayName ?? null
        }
      : null
  })
  const antigravityAccountId =
    record.provider === 'antigravity' && !selection.route
      ? antigravityAccountIdForHome(accountHome)
      : null
  if (antigravityAccountId) {
    return {
      ...selection,
      effectiveRoute: {
        ...effectiveRoute,
        providerId: antigravityAccountProviderId(antigravityAccountId),
        authentication: 'official'
      }
    }
  }
  const authentication = record.ccSwitch
    ? (record.ccSwitch.source ?? 'api')
    : providers.find((provider) => provider.id === effectiveRoute.providerId)?.authentication
  return {
    ...selection,
    ...(resolvedNativeAccount ? { nativeAccount: resolvedNativeAccount } : {}),
    effectiveRoute: { ...effectiveRoute, authentication }
  }
}
