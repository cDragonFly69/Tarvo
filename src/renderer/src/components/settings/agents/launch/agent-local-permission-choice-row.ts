import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import type { AgentLaunchSettingsMutation } from '../../../../../../shared/agent-launch/choices/agent-launch-settings'
import {
  agentChatPermissionModes,
  savedChatPermissionMode
} from '../../../../../../shared/agent-launch/permissions/agent-chat-permission-support'
import { agentArgsSetPermission } from '../../../../../../shared/agent-launch/permissions/agent-permission-args'
import {
  agentPermissionArgs,
  agentPermissionChoices,
  agentPermissionHasTerminalChoice,
  resolveAgentPermission,
  type AgentPermissionSettings
} from '../../../../../../shared/agent-launch/permissions/tui-agent-permission-choice'
import type { AgentPermissionChoiceRow } from '../../../agent/launch-settings/agent-permission-choice-row'

export function buildLocalAgentPermissionChoiceRow(options: {
  agent: TuiAgent
  permissionSettings: AgentPermissionSettings | null
  chatOwnSupported: boolean
  userArgs: string | undefined
  save: (mutation: AgentLaunchSettingsMutation) => void
}): AgentPermissionChoiceRow | undefined {
  const { agent, permissionSettings, chatOwnSupported, userArgs, save } = options
  const choices = agentPermissionChoices(agent)
  if (!permissionSettings || choices.length < 2) {
    return undefined
  }
  const resolved = resolveAgentPermission(agent, permissionSettings)
  const chatSupport = agentChatPermissionModes(agent)
  return {
    choices,
    chatOwnSupported,
    ...resolved,
    terminalChoice: agentPermissionHasTerminalChoice(agent, resolved.choice)
      ? resolved.choice
      : 'own',
    chatChoice:
      chatSupport && resolved.choice !== 'own'
        ? savedChatPermissionMode(chatSupport, resolved.choice)
        : null,
    defaultChoice: resolveAgentPermission(agent, {
      agentPermissionDefault: permissionSettings.agentPermissionDefault
    }).choice,
    onSelect: (choice) => save({ type: 'permission', agent, choice }),
    flag: agentPermissionArgs(agent, resolved.choice),
    argsSetPermission: agentArgsSetPermission(agent, userArgs)
  }
}
