import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  isCcSwitchApp,
  type CcSwitchApp,
  type CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import { botNativeEffort } from '../../../../../../../shared/bots/bot-launch'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../../shared/execution-host/execution-host'
import { syncHomeBotLaunchFromSession } from '@/components/bots/bot-home-model-sync'
import { rememberChatSelection } from '@/lib/agent-session/launch/recent-chat-selection'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'

export function isNativeChatEffortDescriptor(descriptor: SessionOptionDescriptor): boolean {
  return descriptor.id === 'effort' || descriptor.category === 'thought_level'
}

function descriptorSelectValue(
  descriptor: SessionOptionDescriptor | undefined
): string | undefined {
  if (!descriptor || descriptor.kind.type !== 'select') {
    return undefined
  }
  const value =
    descriptor.fallbackModel ?? descriptor.kind.currentValue ?? descriptor.kind.reportedValue
  return value && value.length > 0 ? value : undefined
}

export type NativeChatBotLaunchSyncInput = {
  sessionId: string
  app: CcSwitchApp
  model: string
  effort?: string
}

/** Native Home Chat picks bypass ccSwitch.select; they still belong to the bot's default launch. */
export function nativeChatBotLaunchSync(args: {
  sessionId?: string
  executionHostId?: string
  agent?: string
  route: CcSwitchRoute | null | undefined
  model: SessionOptionDescriptor
  options: readonly SessionOptionDescriptor[]
  change: { kind: 'model'; value: string } | { kind: 'effort'; value: SessionOptionValue }
}): NativeChatBotLaunchSyncInput | undefined {
  if (!args.sessionId || !args.agent || !isCcSwitchApp(args.agent) || args.route) {
    return undefined
  }
  if (args.change.kind === 'model') {
    if (!args.change.value) {
      return undefined
    }
    const effort = botNativeEffort(
      descriptorSelectValue(args.options.find(isNativeChatEffortDescriptor))
    )
    return {
      sessionId: args.sessionId,
      app: args.agent,
      model: args.change.value,
      ...(effort && { effort })
    }
  }
  if (typeof args.change.value !== 'string') {
    return undefined
  }
  const model = descriptorSelectValue(args.model)
  if (!model) {
    return undefined
  }
  const effort = botNativeEffort(args.change.value)
  return {
    sessionId: args.sessionId,
    app: args.agent,
    model,
    ...(effort && { effort })
  }
}

export async function syncNativeChatBotLaunch(
  args: Parameters<typeof nativeChatBotLaunchSync>[0]
): Promise<void> {
  const host = args.executionHostId ?? (args.sessionId ? LOCAL_EXECUTION_HOST_ID : undefined)
  if (host && args.agent && isTuiAgent(args.agent) && !args.route) {
    const model =
      args.change.kind === 'model' ? args.change.value : descriptorSelectValue(args.model)
    const effort =
      args.change.kind === 'effort'
        ? args.change.value
        : descriptorSelectValue(args.options.find(isNativeChatEffortDescriptor))
    rememberChatSelection(
      {
        agent: args.agent,
        model,
        effort: typeof effort === 'string' ? effort : undefined
      },
      host
    )
  }
  const input = host === LOCAL_EXECUTION_HOST_ID ? nativeChatBotLaunchSync(args) : undefined
  if (input) {
    await syncHomeBotLaunchFromSession(input)
  }
}
