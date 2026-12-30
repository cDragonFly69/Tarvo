import { agentStateLabel } from '@/components/agent/status/AgentStateDot'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import { defaultAgentChatLabel } from '../../../../../../shared/agent-session/conversation-naming/agent-session-chat-label'
import { sanitizeSidebarSessionTitle } from '../../../../../../shared/agent-status/presentation/sanitize-sidebar-session-title'
import { getAgentRowPrimaryText } from '../../../../../../shared/agent-status/presentation/agent-row-primary-text'

export function getCompactAgentPrimary(
  agent: DashboardAgentRow,
  conversationName: string | null,
  workspaceTitle?: string | null
): string {
  const cleanName = sanitizeSidebarSessionTitle(conversationName)
  const cleanPrompt = sanitizeSidebarSessionTitle(getAgentRowPrimaryText(agent.entry))
  const cleanWorkspace = sanitizeSidebarSessionTitle(workspaceTitle)
  // "Claude Chat" names every unnamed chat; what the user asked tells them apart.
  const named = cleanName === defaultAgentChatLabel(agent.agentType) ? '' : cleanName
  return (
    named ||
    cleanPrompt ||
    cleanName ||
    cleanWorkspace ||
    agentStateLabel(agentRowDisplayDotState(agent))
  )
}
