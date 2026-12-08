import {
  isCcSwitchApp,
  isCcSwitchModelId,
  isCcSwitchRoute,
  type CcSwitchApp,
  type CcSwitchRoute
} from '../../../../../shared/cc-switch/cc-switch-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { useAppStore } from '@/store/index'
import { legacyStructuredChatRenameOwner } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import {
  structuredChatTabBySessionId,
  structuredChatWorkspacesBySessionId,
  workspaceTabs
} from '../tab-identity/structured-chat-tab-index'
import { launchAgentInNewTabWithOutcome } from './new-tab/launch-agent-in-new-tab'
import { settleAgentTabLaunch } from './new-tab/launch-agent-in-new-tab-host-agents'

function modelRouteChatSource(sourceSessionId: string) {
  const state = useAppStore.getState()
  const workspaces = structuredChatWorkspacesBySessionId(
    state.unifiedTabsByWorktree,
    sourceSessionId
  )
  const workspaceId = workspaces.length === 1 ? workspaces[0] : undefined
  const tab =
    workspaceId &&
    structuredChatTabBySessionId(state.unifiedTabsByWorktree, workspaceId, sourceSessionId)
  if (
    !tab ||
    tab.worktreeId !== workspaceId ||
    workspaceTabs(state.unifiedTabsByWorktree, workspaceId)?.filter(
      (candidate) =>
        candidate.contentType === 'agent-session' && candidate.entityId === sourceSessionId
    ).length !== 1 ||
    legacyStructuredChatRenameOwner(state, tab) !== LOCAL_EXECUTION_HOST_ID
  ) {
    return null
  }
  return { worktreeId: tab.worktreeId, groupId: tab.groupId, tabId: tab.id }
}

/** A separate empty conversation owns the chosen route; the source keeps its history and draft. */
export async function openModelRouteChat(
  sourceSessionId: string,
  app: CcSwitchApp | 'antigravity' | 'dsh',
  route: CcSwitchRoute | null,
  model: string,
  effort?: string
): Promise<void> {
  const isDirectClient = app === 'antigravity' || app === 'dsh'
  if (
    (!isDirectClient && !isCcSwitchApp(app)) ||
    !isCcSwitchModelId(model) ||
    (isDirectClient && route !== null) ||
    (route !== null && (!isCcSwitchRoute(route) || route.app !== app || route.model !== model))
  ) {
    throw new Error('The selected model route does not match the new chat.')
  }
  const source = modelRouteChatSource(sourceSessionId)
  if (!source) {
    throw new Error('The source chat must belong to one workspace on this computer.')
  }
  const sourceUnchanged = (): boolean => {
    const current = modelRouteChatSource(sourceSessionId)
    return (
      current !== null &&
      current.tabId === source.tabId &&
      current.worktreeId === source.worktreeId &&
      current.groupId === source.groupId
    )
  }
  const launchEffort = route ? route.effort : effort
  const result = launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    requestedSurface: 'chat',
    selectedExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    workspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    worktreeId: source.worktreeId,
    groupId: source.groupId,
    agent: app,
    sessionOptions: {
      model,
      ...(launchEffort ? { effort: launchEffort } : {})
    },
    ...(route ? { ccSwitchRoute: { ...route } } : {}),
    beforeSurfaceOpen: sourceUnchanged,
    beforeCreate: sourceUnchanged,
    onStructuredHostDeclined: () => ({ opened: false })
  })
  const settlement = await settleAgentTabLaunch(result)
  if (settlement.kind !== 'structured') {
    if (settlement.kind === 'failed' && settlement.error instanceof Error) {
      throw settlement.error
    }
    throw new Error('The new model chat could not be confirmed. Check its tab before trying again.')
  }
}
