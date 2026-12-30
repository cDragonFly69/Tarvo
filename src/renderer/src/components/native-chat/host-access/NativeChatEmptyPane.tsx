import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { basename } from '@/lib/path'
import { useAppStore } from '@/store'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { getWorktreeGitIdentityDisplay } from '../../../../../shared/worktree/row-display/git-identity-display'
import { useBotChatPersona } from '../../bots/bot-chat-persona'
import { createNativeChatComposerWorkspaceSelector } from '../composer/controls/native-chat-composer-workspace'
import { NativeChatEmptyState, type NativeChatEmptyWorkspaceContext } from './NativeChatEmptyState'
import { useNativeChatDailyHeatmapPoints } from './NativeChatDailyHeatmap'
import { BlankChatProjectPicker } from './BlankChatProjectPicker'
import { NativeChatInstallHero } from './NativeChatInstallHero'
import type { NativeChatInstallSlotState } from './NativeChatInstallSlot'
import { useNativeChatTabOwnerWorktreeId } from '../pane/ownership/use-native-chat-tab-owner'

export function NativeChatEmptyPane(props: {
  slot: NativeChatInstallSlotState
  agent: AgentType
  tabId: string
  onSelectStarter?: (prompt: string) => void
}): React.JSX.Element {
  const { slot, agent, tabId, onSelectStarter } = props
  // A chat in a bot's home greets as the bot.
  const ownerWorktreeId = useNativeChatTabOwnerWorktreeId(tabId)
  const persona = useBotChatPersona(ownerWorktreeId)
  const workspaceSelector = useMemo(
    () =>
      createNativeChatComposerWorkspaceSelector(
        tabId,
        ownerWorktreeId ? { worktreeId: ownerWorktreeId, runtimeEnvironmentId: null } : undefined
      ),
    [tabId, ownerWorktreeId]
  )
  const { kind, path, branch, head } = useAppStore(useShallow(workspaceSelector))
  const workspaceContext: NativeChatEmptyWorkspaceContext | null = useMemo(() => {
    if (!path) {
      return null
    }
    const name = basename(path)
    if (!name) {
      return null
    }
    const gitIdentity = getWorktreeGitIdentityDisplay({ branch, head })
    return {
      name,
      branch:
        gitIdentity?.kind === 'branch'
          ? gitIdentity.branchName
          : gitIdentity
            ? gitIdentity.shortHead
            : null,
      isFolder: kind === 'folder'
    }
  }, [path, branch, head, kind])
  const dailyActivity = useNativeChatDailyHeatmapPoints()
  return slot.kind === 'install' ? (
    <NativeChatInstallHero slot={slot} agentLabel={structuredAgentLabel(agent)} />
  ) : (
    <NativeChatEmptyState
      kind="empty"
      agent={agent}
      persona={persona}
      workspaceContext={workspaceContext}
      projectPicker={
        persona || !workspaceContext ? null : (
          <BlankChatProjectPicker tabId={tabId} projectName={workspaceContext.name} />
        )
      }
      dailyActivity={dailyActivity}
      onSelectStarter={onSelectStarter}
    />
  )
}
