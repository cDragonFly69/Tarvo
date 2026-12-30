import type {
  CcSwitchApi,
  CcSwitchRoute,
  CcSwitchSelection
} from '../../../../shared/cc-switch/cc-switch-types'
import {
  antigravityGatewayAccountId,
  subscriptionAccountId
} from '../../../../shared/cc-switch/cc-switch-subscriptions'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../shared/agent-accounts/host-system-default-usage'
import { followSelectedAccount } from './chat-selected-account-follow'
import { ANTIGRAVITY_ACCOUNT_PREFIX } from '@/components/native-chat/session/options/controls/antigravity-account-providers'

export type ProviderAccountProvider = 'antigravity' | 'claude' | 'codex'

export type ProviderAccountSyncEvent =
  | {
      kind: 'account-switched'
      provider: ProviderAccountProvider
      accountId: string
      sessionId: string | null
    }
  | { kind: 'session-route-changed'; sessionId: string }

type PendingProviderAccountSwitch = {
  provider: ProviderAccountProvider
  accountId: string
  targetProviderId: string
  clearRoute: boolean
}

const listeners = new Set<(event: ProviderAccountSyncEvent) => void>()
const pendingSwitches = new Map<string, PendingProviderAccountSwitch>()
const pendingInFlight = new Set<string>()

export function publishProviderAccountSync(event: ProviderAccountSyncEvent): void {
  for (const listener of listeners) {
    try {
      listener(event)
    } catch {
      // Why: one listener failure must not break the completed account switch.
    }
  }
}

export function subscribeProviderAccountSync(
  listener: (event: ProviderAccountSyncEvent) => void
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resetProviderAccountSyncForTest(): void {
  pendingSwitches.clear()
  pendingInFlight.clear()
  listeners.clear()
}

function routeMatchesProvider(route: CcSwitchRoute, provider: ProviderAccountProvider): boolean {
  if (provider === 'antigravity') {
    return antigravityGatewayAccountId(route.providerId) !== undefined
  }
  return route.app === provider && subscriptionAccountId(route.providerId) !== undefined
}

export function providerAccountSourceMatches(
  route: CcSwitchRoute | null,
  agent: string | undefined,
  provider: ProviderAccountProvider
): boolean {
  return route ? routeMatchesProvider(route, provider) : agent === provider
}

export function targetProviderIdForAccount(
  provider: ProviderAccountProvider,
  accountId: string
): string {
  if (provider === 'antigravity') {
    return accountId.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX)
      ? accountId
      : `${ANTIGRAVITY_ACCOUNT_PREFIX}${accountId}`
  }
  if (accountId === HOST_SYSTEM_DEFAULT_USAGE_IDS[provider]) {
    return 'account:system'
  }
  return accountId.startsWith('account:') ? accountId : `account:${accountId}`
}

export function clearPendingProviderAccountSwitch(sessionId: string): void {
  pendingSwitches.delete(sessionId)
}

export function queuePendingProviderAccountSwitch(args: {
  sessionId: string
  provider: ProviderAccountProvider
  accountId: string
  clearRoute?: boolean
}): void {
  pendingSwitches.set(args.sessionId, {
    provider: args.provider,
    accountId: args.accountId,
    targetProviderId: targetProviderIdForAccount(args.provider, args.accountId),
    clearRoute: args.clearRoute === true
  })
}

function routeEquals(a: CcSwitchRoute | null, b: CcSwitchRoute | null): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.app === b.app && a.providerId === b.providerId && a.model === b.model && a.effort === b.effort
  )
}

export function pendingProviderAccountRoute(
  sessionId: string,
  route: CcSwitchRoute | null
): CcSwitchRoute | null {
  const pending = pendingSwitches.get(sessionId)
  if (!pending) {
    return route
  }
  if (pending.clearRoute) {
    return route?.app === 'antigravity' && routeMatchesProvider(route, 'antigravity') ? null : route
  }
  return route && routeMatchesProvider(route, pending.provider)
    ? { ...route, providerId: pending.targetProviderId }
    : route
}

export function pendingProviderAccountSelection(
  sessionId: string,
  selection: CcSwitchSelection
): CcSwitchSelection {
  const pending = pendingSwitches.get(sessionId)
  if (!pending) {
    return selection
  }
  if (pending.clearRoute) {
    return selection.route?.app === 'antigravity' &&
      routeMatchesProvider(selection.route, 'antigravity')
      ? { ...selection, route: null }
      : selection
  }
  if (!selection.route || !routeMatchesProvider(selection.route, pending.provider)) {
    return selection
  }
  const route = { ...selection.route, providerId: pending.targetProviderId }
  return routeEquals(selection.route, route) ? selection : { ...selection, route }
}

export function pendingProviderAccountQuotaMatch(
  sessionId: string,
  selection: CcSwitchSelection
): { provider: ProviderAccountProvider; accountId: string } | null {
  const pending = pendingSwitches.get(sessionId)
  if (!pending) {
    return null
  }
  if (selection.route && !routeMatchesProvider(selection.route, pending.provider)) {
    return null
  }
  return { provider: pending.provider, accountId: pending.accountId }
}

export async function reconcilePendingProviderAccountSwitch(
  sessionId: string,
  selection: CcSwitchSelection,
  api: CcSwitchApi
): Promise<CcSwitchSelection | null> {
  const pending = pendingSwitches.get(sessionId)
  if (!pending || pendingInFlight.has(sessionId)) {
    return null
  }
  const route = selection.route
  if (pending.clearRoute) {
    if (!route) {
      pendingSwitches.delete(sessionId)
      return null
    }
    if (route.app !== 'antigravity' || !routeMatchesProvider(route, 'antigravity')) {
      pendingSwitches.delete(sessionId)
      return null
    }
  } else {
    if (!route) {
      pendingSwitches.delete(sessionId)
      return null
    }
    if (!routeMatchesProvider(route, pending.provider)) {
      pendingSwitches.delete(sessionId)
      return null
    }
    if (route.providerId === pending.targetProviderId) {
      pendingSwitches.delete(sessionId)
      return null
    }
  }
  if (!selection.canChange) {
    return null
  }
  pendingInFlight.add(sessionId)
  try {
    const next = pending.clearRoute
      ? await api.select({
          sessionId,
          route: null,
          ...(route?.model ? { nativeModel: route.model } : {}),
          ...(route?.effort ? { nativeEffort: route.effort } : {})
        })
      : await api.select({
          sessionId,
          route: { ...route, providerId: pending.targetProviderId }
        })
    if (pending.clearRoute) {
      await followSelectedAccount(sessionId)
    }
    pendingSwitches.delete(sessionId)
    publishProviderAccountSync({ kind: 'session-route-changed', sessionId })
    return next
  } catch {
    pendingSwitches.delete(sessionId)
    publishProviderAccountSync({ kind: 'session-route-changed', sessionId })
    return null
  } finally {
    pendingInFlight.delete(sessionId)
  }
}
