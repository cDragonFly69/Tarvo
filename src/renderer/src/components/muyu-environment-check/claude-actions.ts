import { useAppStore } from '@/store'
import { getKnownExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { settleAgentTabLaunch } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { ClaudeTestModel } from '../../../../shared/muyu/environment-check/claude-readiness'

export function openClaudeRepair(account: boolean) {
  const store = useAppStore.getState()
  store.openSettingsTarget({
    repoId: null,
    hostScope: { kind: 'local' },
    ...(account
      ? {
          pane: 'accounts' as const,
          sectionId: 'accounts-claude',
          intent: 'native-accounts' as const
        }
      : { pane: 'network-proxy' as const, sectionId: 'agents-network-proxy' })
  })
  store.openSettingsPage()
}

export async function openClaudeChat(model: ClaudeTestModel) {
  const state = useAppStore.getState()
  const worktreeId = state.activeWorktreeId
  if (
    !worktreeId ||
    getKnownExecutionHostIdForWorktree(state, worktreeId) !== LOCAL_EXECUTION_HOST_ID
  ) {
    return false
  }
  const launch = launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    requestedSurface: 'chat',
    selectedExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    workspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    worktreeId,
    agent: 'claude',
    sessionOptions: { model },
    onStructuredHostDeclined: () => ({ opened: false })
  })
  const result = await settleAgentTabLaunch(launch)
  return result.kind === 'structured'
}
