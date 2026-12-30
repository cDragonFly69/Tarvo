import { useAppStore } from '@/store/index'
import { getStructuredLaunchStateBySessionId } from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { launchStateLifecycle } from '@/lib/agent-session/launch/structured-agent-session-launch-lifecycle'
import type { CcSwitchApi, CcSwitchSelection } from '../../../../shared/cc-switch/cc-switch-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { ANTIGRAVITY_ACCOUNT_PREFIX } from '@/components/native-chat/session/options/controls/antigravity-account-providers'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { followSelectedAccount } from './chat-selected-account-follow'
import {
  clearPendingProviderAccountSwitch,
  providerAccountSourceMatches,
  publishProviderAccountSync,
  queuePendingProviderAccountSwitch,
  targetProviderIdForAccount,
  type ProviderAccountProvider
} from './provider-account-sync'

export type ActiveAgentSessionTarget = {
  sessionId: string
  agent?: string
  executionHostId?: string
}

/** The focused agent-session tab, including drafts and bot chats. */
export function selectActiveAgentSessionTarget(
  state = useAppStore.getState()
): ActiveAgentSessionTarget | null {
  const worktreeId = state.activeWorktreeId
  if (!worktreeId) {
    return null
  }
  const groups = state.groupsByWorktree?.[worktreeId]
  const activeGroupId = state.activeGroupIdByWorktree?.[worktreeId]
  const focusedGroup =
    (activeGroupId ? groups?.find((group) => group.id === activeGroupId) : undefined) ??
    groups?.find((group) => Boolean(group.activeTabId))
  const tabId = focusedGroup?.activeTabId ?? state.activeTabId
  if (!tabId) {
    return null
  }
  const tab = state.unifiedTabsByWorktree?.[worktreeId]?.find((item) => item.id === tabId)
  if (tab?.contentType !== 'agent-session' || !tab.entityId) {
    return null
  }
  const launch = getStructuredLaunchStateBySessionId(tab.entityId)
  return {
    sessionId: tab.entityId,
    agent: tab.agentSessionAgent ?? launch?.intent.agent,
    ...(tab.executionHostId ? { executionHostId: tab.executionHostId } : {})
  }
}

export function selectActiveAgentSessionId(state = useAppStore.getState()): string | null {
  return selectActiveAgentSessionTarget(state)?.sessionId ?? null
}

async function syncSessionTarget(args: {
  target: ActiveAgentSessionTarget
  provider: ProviderAccountProvider
  accountId: string
  api: CcSwitchApi | undefined
}): Promise<string | null> {
  const { target, provider, accountId, api } = args
  const targetProviderId = targetProviderIdForAccount(provider, accountId)
  const launch = getStructuredLaunchStateBySessionId(target.sessionId)
  if (launch && launchStateLifecycle(launch) === 'pending') {
    const agent = target.agent ?? launch.intent.agent
    const route = launch.intent.params.ccSwitchRoute ?? null
    if (route) {
      if (!providerAccountSourceMatches(route, agent, provider)) {
        return null
      }
      const clearRoute = provider === 'antigravity' && route.app === 'antigravity'
      if (clearRoute || route.providerId !== targetProviderId) {
        queuePendingProviderAccountSwitch({
          sessionId: target.sessionId,
          provider,
          accountId,
          ...(clearRoute ? { clearRoute: true } : {})
        })
      } else {
        clearPendingProviderAccountSwitch(target.sessionId)
      }
      return target.sessionId
    }
    return agent === provider ? target.sessionId : null
  }
  if (!api) {
    return null
  }
  let selection: CcSwitchSelection
  try {
    selection = await api.selection(target.sessionId)
  } catch {
    return null
  }
  const route = selection.route
  const agent = target.agent
  const matches = route
    ? providerAccountSourceMatches(route, agent, provider)
    : agent === provider ||
      (provider === 'antigravity' &&
        selection.effectiveRoute?.providerId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX) === true)
  if (!matches) {
    return null
  }
  if (!route) {
    clearPendingProviderAccountSwitch(target.sessionId)
    await followSelectedAccount(target.sessionId)
    return target.sessionId
  }
  if (provider === 'antigravity' && route.app === 'antigravity') {
    if (route.providerId === targetProviderId) {
      clearPendingProviderAccountSwitch(target.sessionId)
      return target.sessionId
    }
    if (!selection.canChange) {
      queuePendingProviderAccountSwitch({
        sessionId: target.sessionId,
        provider,
        accountId,
        clearRoute: true
      })
      return target.sessionId
    }
    try {
      await api.select({
        sessionId: target.sessionId,
        route: null,
        ...(route.model ? { nativeModel: route.model } : {}),
        ...(route.effort ? { nativeEffort: route.effort } : {})
      })
      await followSelectedAccount(target.sessionId)
      clearPendingProviderAccountSwitch(target.sessionId)
    } catch {
      clearPendingProviderAccountSwitch(target.sessionId)
    }
    return target.sessionId
  }
  if (route.providerId === targetProviderId) {
    clearPendingProviderAccountSwitch(target.sessionId)
    return target.sessionId
  }
  if (!selection.canChange) {
    queuePendingProviderAccountSwitch({
      sessionId: target.sessionId,
      provider,
      accountId
    })
    return target.sessionId
  }
  try {
    await api.select({
      sessionId: target.sessionId,
      route: { ...route, providerId: targetProviderId }
    })
    clearPendingProviderAccountSwitch(target.sessionId)
  } catch {
    clearPendingProviderAccountSwitch(target.sessionId)
  }
  return target.sessionId
}

/** Re-point the focused session at the account the sidebar just selected, when it uses that provider. */
export async function syncActiveSessionProviderAccountSwitch(args: {
  provider: ProviderAccountProvider
  accountId: string
  api?: CcSwitchApi
  /** The host whose selection changed; this computer when absent. */
  host?: RuntimeClientTarget
}): Promise<string | null> {
  const api = args.api ?? (typeof window === 'undefined' ? undefined : window.api?.ccSwitch)
  let sessionId: string | null = null
  try {
    const target = selectActiveAgentSessionTarget()
    // Why: CC Switch route APIs live on the local host; remote/paired sessions need host RPC.
    const isLocalSession =
      target !== null &&
      (target.executionHostId === undefined || target.executionHostId === LOCAL_EXECUTION_HOST_ID)
    if (args.host?.kind === 'environment') {
      if (
        target?.agent !== args.provider ||
        target.executionHostId !== executionHostIdForStructuredTarget(args.host)
      ) {
        return null
      }
      await followSelectedAccount(target.sessionId, args.host)
      sessionId = target.sessionId
    } else if (target && isLocalSession) {
      sessionId = await syncSessionTarget({
        target,
        provider: args.provider,
        accountId: args.accountId,
        api
      })
    }
  } catch {
    // Why: a session sync failure must not turn the completed account switch into an error.
  }
  publishProviderAccountSync({
    kind: 'account-switched',
    provider: args.provider,
    accountId: args.accountId,
    sessionId
  })
  return sessionId
}
